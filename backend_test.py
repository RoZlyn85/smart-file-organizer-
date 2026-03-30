#!/usr/bin/env python3
"""
Smart File Organizer Backend API Test Suite
Tests all backend endpoints for the file organization system
"""

import requests
import json
import sys
import time
from typing import Dict, Any, List

# Backend URL from environment configuration
BACKEND_URL = "https://mobile-file-brain-1.preview.emergentagent.com/api"

class BackendTester:
    def __init__(self):
        self.base_url = BACKEND_URL
        self.session = requests.Session()
        self.test_results = []
        self.created_category_id = None
        self.analyzed_file_id = None
        self.taxes_category_id = None
        
    def log_test(self, test_name: str, success: bool, details: str = "", response_data: Any = None):
        """Log test results"""
        status = "✅ PASS" if success else "❌ FAIL"
        print(f"{status} {test_name}")
        if details:
            print(f"   Details: {details}")
        if response_data and not success:
            print(f"   Response: {response_data}")
        print()
        
        self.test_results.append({
            "test": test_name,
            "success": success,
            "details": details,
            "response": response_data
        })
    
    def test_api_health(self):
        """Test basic API connectivity"""
        try:
            response = self.session.get(f"{self.base_url}/")
            if response.status_code == 200:
                data = response.json()
                self.log_test("API Health Check", True, f"API version: {data.get('version', 'unknown')}")
                return True
            else:
                self.log_test("API Health Check", False, f"Status: {response.status_code}", response.text)
                return False
        except Exception as e:
            self.log_test("API Health Check", False, f"Connection error: {str(e)}")
            return False
    
    def test_get_categories_initial(self):
        """Test GET /api/categories - Should return default categories"""
        try:
            response = self.session.get(f"{self.base_url}/categories")
            if response.status_code == 200:
                categories = response.json()
                
                # Check if we have the expected default categories
                expected_categories = ["Work", "Personal", "Taxes", "Auto", "Medical", "Travel", "Finance", "Other"]
                category_names = [cat['name'] for cat in categories]
                
                # Store taxes category ID for later use
                for cat in categories:
                    if cat['name'] == 'Taxes':
                        self.taxes_category_id = cat['id']
                        break
                
                missing_categories = [cat for cat in expected_categories if cat not in category_names]
                
                if not missing_categories and len(categories) >= 8:
                    self.log_test("GET /api/categories (initial)", True, 
                                f"Found {len(categories)} categories including all defaults")
                    return True
                else:
                    self.log_test("GET /api/categories (initial)", False, 
                                f"Missing categories: {missing_categories}, Found: {category_names}")
                    return False
            else:
                self.log_test("GET /api/categories (initial)", False, 
                            f"Status: {response.status_code}", response.text)
                return False
        except Exception as e:
            self.log_test("GET /api/categories (initial)", False, f"Error: {str(e)}")
            return False
    
    def test_create_category(self):
        """Test POST /api/categories - Create custom category"""
        try:
            category_data = {
                "name": "Insurance",
                "icon": "shield",
                "color": "#f97316"
            }
            
            response = self.session.post(f"{self.base_url}/categories", json=category_data)
            if response.status_code == 200:
                created_category = response.json()
                self.created_category_id = created_category['id']
                
                # Verify the created category has correct data
                if (created_category['name'] == "Insurance" and 
                    created_category['icon'] == "shield" and 
                    created_category['color'] == "#f97316"):
                    self.log_test("POST /api/categories", True, 
                                f"Created category: {created_category['name']} (ID: {self.created_category_id})")
                    return True
                else:
                    self.log_test("POST /api/categories", False, 
                                "Category created but data doesn't match", created_category)
                    return False
            else:
                self.log_test("POST /api/categories", False, 
                            f"Status: {response.status_code}", response.text)
                return False
        except Exception as e:
            self.log_test("POST /api/categories", False, f"Error: {str(e)}")
            return False
    
    def test_get_categories_after_create(self):
        """Test GET /api/categories - Verify new category was added"""
        try:
            response = self.session.get(f"{self.base_url}/categories")
            if response.status_code == 200:
                categories = response.json()
                category_names = [cat['name'] for cat in categories]
                
                if "Insurance" in category_names:
                    self.log_test("GET /api/categories (after create)", True, 
                                f"Insurance category found in {len(categories)} total categories")
                    return True
                else:
                    self.log_test("GET /api/categories (after create)", False, 
                                f"Insurance category not found. Categories: {category_names}")
                    return False
            else:
                self.log_test("GET /api/categories (after create)", False, 
                            f"Status: {response.status_code}", response.text)
                return False
        except Exception as e:
            self.log_test("GET /api/categories (after create)", False, f"Error: {str(e)}")
            return False
    
    def test_analyze_document(self):
        """Test POST /api/analyze - Analyze a PDF document"""
        try:
            file_data = {
                "name": "tax_return_2024.pdf",
                "mime_type": "application/pdf",
                "size": 250000,
                "original_path": "/storage/documents/tax_return_2024.pdf"
            }
            
            response = self.session.post(f"{self.base_url}/analyze", json=file_data)
            if response.status_code == 200:
                analysis = response.json()
                self.analyzed_file_id = analysis['file_id']
                
                # Check required fields
                required_fields = ['file_id', 'name', 'file_type', 'suggested_category', 'summary', 'confidence']
                missing_fields = [field for field in required_fields if field not in analysis]
                
                if not missing_fields:
                    self.log_test("POST /api/analyze (document)", True, 
                                f"Analyzed {analysis['name']}, suggested: {analysis['suggested_category']} "
                                f"(confidence: {analysis['confidence']:.2f})")
                    return True
                else:
                    self.log_test("POST /api/analyze (document)", False, 
                                f"Missing fields: {missing_fields}", analysis)
                    return False
            else:
                self.log_test("POST /api/analyze (document)", False, 
                            f"Status: {response.status_code}", response.text)
                return False
        except Exception as e:
            self.log_test("POST /api/analyze (document)", False, f"Error: {str(e)}")
            return False
    
    def test_analyze_audio(self):
        """Test POST /api/analyze - Analyze an audio file"""
        try:
            file_data = {
                "name": "meeting_recording.mp3",
                "mime_type": "audio/mpeg",
                "size": 5000000,
                "original_path": "/storage/audio/meeting_recording.mp3"
            }
            
            response = self.session.post(f"{self.base_url}/analyze", json=file_data)
            if response.status_code == 200:
                analysis = response.json()
                
                # Check required fields
                required_fields = ['file_id', 'name', 'file_type', 'suggested_category', 'summary', 'confidence']
                missing_fields = [field for field in required_fields if field not in analysis]
                
                if not missing_fields and analysis['file_type'] == 'audio':
                    self.log_test("POST /api/analyze (audio)", True, 
                                f"Analyzed {analysis['name']}, type: {analysis['file_type']}, "
                                f"suggested: {analysis['suggested_category']}")
                    return True
                else:
                    self.log_test("POST /api/analyze (audio)", False, 
                                f"Missing fields: {missing_fields} or wrong file_type", analysis)
                    return False
            else:
                self.log_test("POST /api/analyze (audio)", False, 
                            f"Status: {response.status_code}", response.text)
                return False
        except Exception as e:
            self.log_test("POST /api/analyze (audio)", False, f"Error: {str(e)}")
            return False
    
    def test_get_files(self):
        """Test GET /api/files - Should return analyzed files"""
        try:
            response = self.session.get(f"{self.base_url}/files")
            if response.status_code == 200:
                files = response.json()
                
                if len(files) >= 2:  # Should have at least the 2 files we analyzed
                    file_names = [f['name'] for f in files]
                    expected_files = ["tax_return_2024.pdf", "meeting_recording.mp3"]
                    found_files = [f for f in expected_files if f in file_names]
                    
                    if len(found_files) >= 2:
                        self.log_test("GET /api/files", True, 
                                    f"Found {len(files)} files including analyzed ones: {found_files}")
                        return True
                    else:
                        self.log_test("GET /api/files", False, 
                                    f"Expected files not found. Found: {file_names}")
                        return False
                else:
                    self.log_test("GET /api/files", False, 
                                f"Expected at least 2 files, found {len(files)}")
                    return False
            else:
                self.log_test("GET /api/files", False, 
                            f"Status: {response.status_code}", response.text)
                return False
        except Exception as e:
            self.log_test("GET /api/files", False, f"Error: {str(e)}")
            return False
    
    def test_organize_file(self):
        """Test POST /api/organize - Organize the analyzed file"""
        if not self.analyzed_file_id or not self.taxes_category_id:
            self.log_test("POST /api/organize", False, 
                        "Cannot test - missing file_id or taxes_category_id from previous tests")
            return False
        
        try:
            organize_data = {
                "file_id": self.analyzed_file_id,
                "category_id": self.taxes_category_id,
                "action": "move"
            }
            
            response = self.session.post(f"{self.base_url}/organize", json=organize_data)
            if response.status_code == 200:
                result = response.json()
                
                if result.get('message') and result.get('category'):
                    self.log_test("POST /api/organize", True, 
                                f"Organized file to {result['category']} category")
                    return True
                else:
                    self.log_test("POST /api/organize", False, 
                                "Missing expected response fields", result)
                    return False
            else:
                self.log_test("POST /api/organize", False, 
                            f"Status: {response.status_code}", response.text)
                return False
        except Exception as e:
            self.log_test("POST /api/organize", False, f"Error: {str(e)}")
            return False
    
    def test_get_organized_files(self):
        """Test GET /api/files?organized=true - Should show organized files"""
        try:
            response = self.session.get(f"{self.base_url}/files?organized=true")
            if response.status_code == 200:
                organized_files = response.json()
                
                if len(organized_files) >= 1:
                    # Check if our organized file is there
                    organized_file_ids = [f['id'] for f in organized_files]
                    if self.analyzed_file_id in organized_file_ids:
                        self.log_test("GET /api/files?organized=true", True, 
                                    f"Found {len(organized_files)} organized files including our test file")
                        return True
                    else:
                        self.log_test("GET /api/files?organized=true", False, 
                                    f"Our organized file not found in {len(organized_files)} organized files")
                        return False
                else:
                    self.log_test("GET /api/files?organized=true", False, 
                                "No organized files found")
                    return False
            else:
                self.log_test("GET /api/files?organized=true", False, 
                            f"Status: {response.status_code}", response.text)
                return False
        except Exception as e:
            self.log_test("GET /api/files?organized=true", False, f"Error: {str(e)}")
            return False
    
    def test_get_stats(self):
        """Test GET /api/stats - Should return updated statistics"""
        try:
            response = self.session.get(f"{self.base_url}/stats")
            if response.status_code == 200:
                stats = response.json()
                
                required_fields = ['total_files', 'organized_files', 'pending_files', 'by_category', 'by_type']
                missing_fields = [field for field in required_fields if field not in stats]
                
                if not missing_fields:
                    self.log_test("GET /api/stats", True, 
                                f"Total: {stats['total_files']}, Organized: {stats['organized_files']}, "
                                f"Pending: {stats['pending_files']}")
                    return True
                else:
                    self.log_test("GET /api/stats", False, 
                                f"Missing fields: {missing_fields}", stats)
                    return False
            else:
                self.log_test("GET /api/stats", False, 
                            f"Status: {response.status_code}", response.text)
                return False
        except Exception as e:
            self.log_test("GET /api/stats", False, f"Error: {str(e)}")
            return False
    
    def test_delete_custom_category(self):
        """Test DELETE /api/categories/{id} - Delete custom category"""
        if not self.created_category_id:
            self.log_test("DELETE /api/categories/{id}", False, 
                        "Cannot test - no custom category ID from previous tests")
            return False
        
        try:
            response = self.session.delete(f"{self.base_url}/categories/{self.created_category_id}")
            if response.status_code == 200:
                result = response.json()
                if result.get('message'):
                    self.log_test("DELETE /api/categories/{id}", True, 
                                f"Deleted custom category: {result['message']}")
                    return True
                else:
                    self.log_test("DELETE /api/categories/{id}", False, 
                                "Missing success message", result)
                    return False
            else:
                self.log_test("DELETE /api/categories/{id}", False, 
                            f"Status: {response.status_code}", response.text)
                return False
        except Exception as e:
            self.log_test("DELETE /api/categories/{id}", False, f"Error: {str(e)}")
            return False
    
    def run_all_tests(self):
        """Run all backend API tests in sequence"""
        print(f"🚀 Starting Smart File Organizer Backend API Tests")
        print(f"Backend URL: {self.base_url}")
        print("=" * 60)
        
        # Test sequence following the review request
        tests = [
            self.test_api_health,
            self.test_get_categories_initial,
            self.test_create_category,
            self.test_get_categories_after_create,
            self.test_analyze_document,
            self.test_analyze_audio,
            self.test_get_files,
            self.test_organize_file,
            self.test_get_organized_files,
            self.test_get_stats,
            self.test_delete_custom_category
        ]
        
        passed = 0
        failed = 0
        
        for test in tests:
            if test():
                passed += 1
            else:
                failed += 1
            time.sleep(0.5)  # Small delay between tests
        
        print("=" * 60)
        print(f"📊 Test Results Summary:")
        print(f"✅ Passed: {passed}")
        print(f"❌ Failed: {failed}")
        print(f"📈 Success Rate: {(passed/(passed+failed)*100):.1f}%")
        
        if failed > 0:
            print("\n🔍 Failed Tests:")
            for result in self.test_results:
                if not result['success']:
                    print(f"   • {result['test']}: {result['details']}")
        
        return failed == 0

def main():
    """Main test execution"""
    tester = BackendTester()
    success = tester.run_all_tests()
    
    if success:
        print("\n🎉 All tests passed! Backend API is working correctly.")
        sys.exit(0)
    else:
        print("\n⚠️  Some tests failed. Check the details above.")
        sys.exit(1)

if __name__ == "__main__":
    main()