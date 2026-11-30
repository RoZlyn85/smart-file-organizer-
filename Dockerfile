FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY frontend/package.json frontend/yarn.lock ./
RUN yarn install --non-interactive --frozen-lockfile
COPY frontend/ ./
ENV EXPO_PUBLIC_BACKEND_URL=""
RUN yarn build && test -f dist/index.html
FROM python:3.11-slim
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/ .
RUN python -m compileall -q .
COPY --from=build /app/dist ./web
ENV DB_NAME=file_organizer
EXPOSE 8000
CMD ["sh","-c","uvicorn server:app --host 0.0.0.0 --port ${PORT:-8000}"]
