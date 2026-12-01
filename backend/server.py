from fastapi import FastAPI, APIRouter, HTTPException, UploadFile, File as FastAPIFile
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional
import uuid
from datetime import datetime
import base64
import httpx
import asyncio
import time
import random
import hashlib
from datetime import timezone
from pymongo.errors import PyMongoError
from email.utils import parsedate_to_datetime
import json
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / '.env')

# MongoDB connection
mongo_url = os.environ['MONGO_URL']
client = AsyncIOMotorClient(mongo_url, serverSelectionTimeoutMS=5000, maxPoolSize=5)
db = client[os.environ.get('DB_NAME', 'file_organizer')]

# Create the main app
app = FastAPI()

# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")

# Configure logging
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# ============ Models ============

class Category(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    icon: str = "folder"
    color: str = "#6366f1"
    is_default: bool = False
    created_at: datetime = Field(default_factory=datetime.utcnow)

class CategoryCreate(BaseModel):
    name: str
    icon: str = "folder"
    color: str = "#6366f1"

class FileMetadata(BaseModel):
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    name: str
    mime_type: str
    size: int
    original_path: str
    category_id: Optional[str] = None
    category_name: Optional[str] = None
    file_type: str  # document, image, audio, video, archive, other
    summary: Optional[str] = None
    ai_suggested_category: Optional[str] = None
    is_organized: bool = False
    created_at: datetime = Field(default_factory=datetime.utcnow)
    organized_at: Optional[datetime] = None

class FileAnalysisRequest(BaseModel):
    name: str
    mime_type: str
    size: int
    content_base64: Optional[str] = None  # Base64 content for documents
    content_text: Optional[str] = None  # Plain text content (for text files or transcriptions)
    original_path: str
    ai_base_url: str = ''
    ai_model: str = ''
    ai_api_key: str = ''

class FileAnalysisResponse(BaseModel):
    file_id: str
    name: str
    file_type: str
    suggested_category: str
    summary: str
    confidence: float

class OrganizeConfirmation(BaseModel):
    file_id: str
    category_id: str
    action: str = "move"  # move or copy

class BulkOrganizeRequest(BaseModel):
    files: List[OrganizeConfirmation]

# ============ Helper Functions ============

def get_file_type(mime_type: str) -> str:
    """Determine file type category from MIME type"""
    if mime_type.startswith('image/'):
        return 'image'
    elif mime_type.startswith('video/'):
        return 'video'
    elif mime_type.startswith('audio/') or mime_type in ['video/mp4', 'audio/aac', 'audio/mpeg', 'audio/wav']:
        if 'audio' in mime_type:
            return 'audio'
        return 'video'
    elif mime_type in ['application/pdf', 'application/msword', 
                       'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                       'text/plain', 'text/csv', 'application/rtf']:
        return 'document'
    elif mime_type in ['application/zip', 'application/x-rar-compressed', 
                       'application/x-7z-compressed', 'application/gzip']:
        return 'archive'
    else:
        return 'other'


# Single-worker test deployment: serialize inference and keep quota state in memory.
_xlock = asyncio.Lock()
_xstate = {}
_xmodels = (0, set())

def retry_delay(reply, attempt):
    value = reply.headers.get('Retry-After')
    if value:
        try:
            return max(0, float(value))
        except ValueError:
            try:
                return max(0, parsedate_to_datetime(value).timestamp() - time.time())
            except (ValueError, TypeError):
                pass
    return 2 ** attempt + random.random() * .3

async def xkiro_call(http, base, headers, payload):
    global _xmodels
    key = hashlib.sha256(headers['Authorization'].encode()).hexdigest()
    async with _xlock:
        state = _xstate.setdefault(key, {'checked': 0, 'remaining': 0, 'until': 0})
        async def sync():
            try:
                res = await http.get(base + '/usage', headers=headers)
                res.raise_for_status()
                tokens = res.json()['free_tokens']
                remaining = tokens['remaining']
                if remaining is None and tokens['limit_per_day'] is not None:
                    raise ValueError('Missing quota')
                if remaining is not None and (type(remaining) is not int or remaining < 0):
                    raise ValueError('Invalid quota')
                state.update(checked=time.monotonic(), remaining=remaining, day=datetime.now(timezone.utc).date())
            except Exception:
                raise HTTPException(503, 'xKiro usage lookup failed; check key and quota endpoint')
        if time.monotonic() - _xmodels[0] >= 300 or not _xmodels[1]:
            res = await http.get(base + '/models')
            if res.status_code != 200:
                raise HTTPException(503, 'xKiro model catalog unavailable')
            _xmodels = (time.monotonic(), {m['id'] for m in res.json()['data'] if m.get('access_tier') == 'free'})
        if payload['model'] not in _xmodels[1]:
            raise HTTPException(400, 'Select a free xKiro model')
        # Conservative byte-based input estimate plus output and framing reserve.
        reserve = len(json.dumps(payload, ensure_ascii=False).encode()) + payload['max_tokens'] + 512
        for attempt in range(4):
            if state['until'] > time.monotonic():
                wait = state['until'] - time.monotonic()
                if wait > 10:
                    raise HTTPException(429, 'xKiro rate limit; resume after cooldown', headers={'Retry-After': str(int(wait)+1)})
                await asyncio.sleep(wait)
            if not state['checked'] or time.monotonic()-state['checked'] >= 60 or state.get('day') != datetime.now(timezone.utc).date():
                await sync()
            if state['remaining'] is not None and state['remaining'] < reserve:
                await sync()
                if state['remaining'] is not None and state['remaining'] < reserve:
                    raise HTTPException(429, 'xKiro free-token allowance insufficient; queue paused')
            try:
                reply = await http.post(base + '/chat/completions', headers=headers, json=payload)
            except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout):
                if attempt == 3:
                    raise HTTPException(503, 'Provider connection unavailable')
                await asyncio.sleep(2 ** attempt)
                continue
            except httpx.TimeoutException:
                state['checked'] = 0
                raise HTTPException(504, 'Provider completion uncertain; queue paused')
            if reply.status_code == 200:
                if reply.headers.get('x-ratelimit-remaining-requests') == '0':
                    state['until'] = time.monotonic() + 60
                used = reply.json().get('usage', {}).get('total_tokens')
                if type(used) is int and used >= 0 and state['remaining'] is not None:
                    state['remaining'] = max(0, state['remaining'] - used)
                elif type(used) is not int:
                    state['checked'] = 0
                return reply
            if reply.status_code not in (429, 500, 502, 503):
                return reply
            if reply.status_code == 429:
                await sync()
                if state['remaining'] is not None and state['remaining'] < reserve:
                    raise HTTPException(429, 'xKiro free-token allowance insufficient; queue paused')
            delay = retry_delay(reply, attempt)
            state['until'] = time.monotonic() + delay
            if attempt == 3 or delay > 10 or reply.headers.get('X-Should-Retry','').lower() == 'false':
                raise HTTPException(reply.status_code, 'xKiro cooldown or retry limit; queue paused', headers={'Retry-After': str(int(delay)+1)})
            await asyncio.sleep(delay)
            state['checked'] = 0

async def analyze_with_claude(file_name: str, file_type: str, content_text: str = None, categories: List[str] = None, is_transcription: bool = False, config: FileAnalysisRequest = None) -> dict:
    """Use Claude to analyze file content and suggest category"""
    try:
        api_key = config.ai_api_key if config else ''
        if not api_key:
            raise HTTPException(400, 'AI configuration required')
        # Different system messages based on whether we have actual content
        if content_text and len(content_text.strip()) > 10:
            system_msg = """You are a smart file organizer AI. Your job is to analyze file content and suggest the best category for organization.

You must respond ONLY with valid JSON in this exact format:
{"category": "category_name", "summary": "1-2 sentence summary of ACTUAL content", "confidence": 0.85}

IMPORTANT: 
- The summary must describe the ACTUAL content provided, not guess based on filename
- Be specific about what the content is about
- If it's a transcription, summarize what was said/discussed
- Confidence should be high (0.8-1.0) when you have actual content to analyze"""
        else:
            system_msg = """You are a smart file organizer AI. Analyze files based on filename only when no content is available.

You must respond ONLY with valid JSON in this exact format:
{"category": "category_name", "summary": "Brief description based on filename", "confidence": 0.3}

IMPORTANT:
- When you only have a filename, keep confidence LOW (0.2-0.4)
- Summary should indicate this is based on filename only
- Be honest that you cannot determine actual content"""
        
        allowed = {'https://api.groq.com/openai/v1', 'https://generativelanguage.googleapis.com/v1beta/openai', 'https://openrouter.ai/api/v1', 'https://api.openai.com/v1', 'https://api.xkiro.com/v1'}
        base = config.ai_base_url.rstrip('/')
        if base not in allowed:
            raise HTTPException(400, 'Unsupported provider endpoint')
        
        available_categories = categories if categories else ["Work", "Personal", "Taxes", "Auto", "Medical", "Travel", "Finance", "Other"]
        
        if content_text and len(content_text.strip()) > 10:
            content_type = "Audio transcription" if is_transcription else "File content"
            prompt = f"""Analyze this file and suggest a category:

File name: {file_name}
File type: {file_type}

{content_type}:
{content_text}

Available categories: {', '.join(available_categories)}

Provide a summary of the ACTUAL content above. Respond with JSON only."""
        else:
            prompt = f"""Analyze this file based on filename only:

File name: {file_name}
File type: {file_type}
Note: No content available - analysis based on filename only.

Available categories: {', '.join(available_categories)}

Respond with JSON only."""
        
        async with httpx.AsyncClient(timeout=45, follow_redirects=False) as http:
            headers = {'Authorization': 'Bearer ' + api_key}
            payload = {'model': config.ai_model, 'messages': [{'role':'system','content':system_msg},{'role':'user','content':prompt}], 'max_tokens': 350}
            reply = await xkiro_call(http, base, headers, payload) if base == 'https://api.xkiro.com/v1' else await http.post(base + '/chat/completions', headers=headers, json=payload)
            if reply.status_code != 200:
                raise HTTPException(429 if reply.status_code == 429 else 502, f'AI provider rejected request (HTTP {reply.status_code})')
            choice = reply.json()['choices'][0]
            if choice.get('finish_reason') == 'length':
                raise HTTPException(422, 'AI response truncated')
            response = choice['message']['content']
        
        # Parse response
        import json
        try:
            # Try to extract JSON from response
            response_text = response.strip()
            if response_text.startswith('```'):
                response_text = response_text.split('```')[1]
                if response_text.startswith('json'):
                    response_text = response_text[4:]
            result = json.loads(response_text)
            if not isinstance(result, dict) or not isinstance(result.get('category'), str) or not isinstance(result.get('summary'), str) or type(result.get('confidence')) not in (int, float) or not 0 <= result['confidence'] <= 1:
                raise HTTPException(422, 'Invalid AI analysis response')
            return result
        except json.JSONDecodeError:
            logger.error('Failed to parse AI response')
            raise HTTPException(422, 'Malformed or truncated AI response')
            
    except HTTPException:
        raise
    except Exception as e:
        logger.error('AI analysis failed')
        raise HTTPException(502, 'AI analysis failed; queue paused')

# ============ Routes ============

@api_router.get("/")
async def root():
    return {"message": "Smart File Organizer API", "version": "1.0.0"}

@api_router.get("/health")
async def health():
    try:
        await client.admin.command('ping')
    except PyMongoError:
        raise HTTPException(503, 'MongoDB unavailable; check URI and Atlas network access')
    return {"status": "ok", "database": "connected"}

class ModelCatalogRequest(BaseModel):
    ai_base_url: str
    ai_api_key: str = ""

@api_router.post("/models")
async def provider_models(request: ModelCatalogRequest):
    base = request.ai_base_url.rstrip("/")
    allowed = {'https://api.groq.com/openai/v1', 'https://generativelanguage.googleapis.com/v1beta/openai', 'https://openrouter.ai/api/v1', 'https://api.openai.com/v1', 'https://api.xkiro.com/v1'}
    if base not in allowed:
        raise HTTPException(400, "Unsupported provider")
    try:
        async with httpx.AsyncClient(timeout=20, follow_redirects=False) as http:
            headers = {} if base == 'https://api.xkiro.com/v1' else {'Authorization': 'Bearer ' + request.ai_api_key}
            reply = await http.get(base + '/models', headers=headers)
            reply.raise_for_status()
            models = reply.json()['data']
        if base == 'https://api.xkiro.com/v1':
            models = [m for m in models if m.get('access_tier') == 'free']
        elif base == 'https://openrouter.ai/api/v1':
            models = [m for m in models if str(m.get('id','')).endswith(':free')]
        return {"models": sorted({m['id'] for m in models if isinstance(m.get('id'),str)})}
    except Exception:
        raise HTTPException(502, "Model catalog unavailable")

# Categories endpoints
@api_router.get("/categories", response_model=List[Category])
async def get_categories():
    """Get all categories"""
    categories = await db.categories.find().to_list(100)
    if not categories:
        # Create default categories
        defaults = [
            Category(name="Work", icon="briefcase", color="#3b82f6", is_default=True),
            Category(name="Personal", icon="person", color="#8b5cf6", is_default=True),
            Category(name="Taxes", icon="document-text", color="#10b981", is_default=True),
            Category(name="Auto", icon="car", color="#f59e0b", is_default=True),
            Category(name="Medical", icon="medkit", color="#ef4444", is_default=True),
            Category(name="Travel", icon="airplane", color="#06b6d4", is_default=True),
            Category(name="Finance", icon="cash", color="#84cc16", is_default=True),
            Category(name="Other", icon="folder", color="#6b7280", is_default=True),
        ]
        for cat in defaults:
            await db.categories.insert_one(cat.dict())
        return defaults
    return [Category(**cat) for cat in categories]

@api_router.post("/categories", response_model=Category)
async def create_category(category: CategoryCreate):
    """Create a custom category"""
    cat_obj = Category(**category.dict())
    await db.categories.insert_one(cat_obj.dict())
    return cat_obj

@api_router.delete("/categories/{category_id}")
async def delete_category(category_id: str):
    """Delete a custom category"""
    result = await db.categories.delete_one({"id": category_id, "is_default": False})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Category not found or is a default category")
    return {"message": "Category deleted"}

# File analysis endpoints
@api_router.post("/summarize-chunk")
async def summarize_chunk(request: FileAnalysisRequest):
    if not request.content_text or len(request.content_text) > 12000:
        raise HTTPException(400, "Chunk must contain 1 to 12000 characters")
    result = await analyze_with_claude(request.name, get_file_type(request.mime_type), request.content_text, ["Other"], False, request)
    return {"summary": result["summary"]}

@api_router.post("/analyze", response_model=FileAnalysisResponse)
async def analyze_file(request: FileAnalysisRequest):
    """Analyze a single file and suggest category"""
    if request.content_text and len(request.content_text) > 12000:
        raise HTTPException(413, "Split content into chunks before analysis")
    file_type = get_file_type(request.mime_type)
    
    # Get available categories
    try:
        categories = await db.categories.find().to_list(100)
    except PyMongoError:
        raise HTTPException(503, 'MongoDB category lookup failed; check Atlas connectivity and database permissions')
    category_names = [cat['name'] for cat in categories] if categories else None
    
    # Determine content to analyze
    content_text = None
    is_transcription = False
    
    # Priority: content_text (direct text/transcription) > content_base64 (decoded)
    if request.content_text and len(request.content_text.strip()) > 10:
        content_text = request.content_text
        is_transcription = file_type == 'audio'
    elif request.content_base64:
        try:
            content_text = base64.b64decode(request.content_base64).decode('utf-8', errors='ignore')
        except:
            content_text = None
    
    # Analyze with Claude
    analysis = await analyze_with_claude(request.name, file_type, content_text, category_names, is_transcription, request)
    
    # Save file metadata
    file_meta = FileMetadata(
        name=request.name,
        mime_type=request.mime_type,
        size=request.size,
        original_path=request.original_path,
        file_type=file_type,
        summary=analysis.get('summary', ''),
        ai_suggested_category=analysis.get('category', 'Other')
    )
    for attempt in range(3):
        try:
            await db.files.update_one({'id': file_meta.id}, {'$setOnInsert': file_meta.dict()}, upsert=True)
            break
        except PyMongoError:
            if attempt == 2:
                raise HTTPException(503, 'Database write unavailable; queue paused')
            await asyncio.sleep(2 ** attempt)
    
    return FileAnalysisResponse(
        file_id=file_meta.id,
        name=file_meta.name,
        file_type=file_type,
        suggested_category=analysis.get('category', 'Other'),
        summary=analysis.get('summary', ''),
        confidence=analysis.get('confidence', 0.5)
    )

@api_router.post("/analyze/batch", response_model=List[FileAnalysisResponse])
async def analyze_files_batch(files: List[FileAnalysisRequest]):
    """Analyze multiple files"""
    results = []
    for file_req in files:
        result = await analyze_file(file_req)
        results.append(result)
    return results

# Organization endpoints
@api_router.post("/organize")
async def organize_file(confirmation: OrganizeConfirmation):
    """Confirm and organize a file"""
    # Get file and category
    file_doc = await db.files.find_one({"id": confirmation.file_id})
    if not file_doc:
        raise HTTPException(status_code=404, detail="File not found")
    
    category_doc = await db.categories.find_one({"id": confirmation.category_id})
    if not category_doc:
        raise HTTPException(status_code=404, detail="Category not found")
    
    # Update file with organization info
    await db.files.update_one(
        {"id": confirmation.file_id},
        {"$set": {
            "category_id": confirmation.category_id,
            "category_name": category_doc['name'],
            "is_organized": True,
            "organized_at": datetime.utcnow()
        }}
    )
    
    return {
        "message": f"File organized to {category_doc['name']}",
        "action": confirmation.action,
        "file_id": confirmation.file_id,
        "category": category_doc['name']
    }

@api_router.post("/organize/batch")
async def organize_files_batch(request: BulkOrganizeRequest):
    """Organize multiple files at once"""
    results = []
    for file_conf in request.files:
        try:
            result = await organize_file(file_conf)
            results.append({"success": True, **result})
        except HTTPException as e:
            results.append({"success": False, "file_id": file_conf.file_id, "error": e.detail})
    return {"results": results}

# File history endpoints
@api_router.get("/files", response_model=List[FileMetadata])
async def get_files(organized: Optional[bool] = None, category_id: Optional[str] = None):
    """Get files with optional filters"""
    query = {}
    if organized is not None:
        query["is_organized"] = organized
    if category_id:
        query["category_id"] = category_id
    
    files = await db.files.find(query).sort("created_at", -1).to_list(1000)
    return [FileMetadata(**f) for f in files]

@api_router.get("/files/{file_id}", response_model=FileMetadata)
async def get_file(file_id: str):
    """Get a specific file"""
    file_doc = await db.files.find_one({"id": file_id})
    if not file_doc:
        raise HTTPException(status_code=404, detail="File not found")
    return FileMetadata(**file_doc)

@api_router.delete("/files/{file_id}")
async def delete_file(file_id: str):
    """Delete a file record"""
    result = await db.files.delete_one({"id": file_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="File not found")
    return {"message": "File record deleted"}

# Stats endpoint
@api_router.get("/stats")
async def get_stats():
    """Get organization statistics"""
    total_files = await db.files.count_documents({})
    organized_files = await db.files.count_documents({"is_organized": True})
    
    # Files by category
    pipeline = [
        {"$match": {"is_organized": True}},
        {"$group": {"_id": "$category_name", "count": {"$sum": 1}}}
    ]
    by_category = await db.files.aggregate(pipeline).to_list(100)
    
    # Files by type
    pipeline = [
        {"$group": {"_id": "$file_type", "count": {"$sum": 1}}}
    ]
    by_type = await db.files.aggregate(pipeline).to_list(100)
    
    return {
        "total_files": total_files,
        "organized_files": organized_files,
        "pending_files": total_files - organized_files,
        "by_category": {item['_id']: item['count'] for item in by_category if item['_id']},
        "by_type": {item['_id']: item['count'] for item in by_type if item['_id']}
    }

# Include the router in the main app
app.include_router(api_router)

app.add_middleware(
    CORSMiddleware,
    allow_credentials=False,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

@app.on_event("shutdown")
async def shutdown_db_client():
    client.close()

# Serve the exported web application from the same container.
web_dir = ROOT_DIR / 'web'
if web_dir.is_dir():
    class SPAFiles(StaticFiles):
        async def get_response(self, path, scope):
            try:
                return await super().get_response(path, scope)
            except StarletteHTTPException as exc:
                if exc.status_code == 404 and not path.startswith('api/') and '.' not in Path(path).name:
                    return FileResponse(web_dir / 'index.html')
                raise
    app.mount('/', SPAFiles(directory=web_dir, html=True), name='web')
