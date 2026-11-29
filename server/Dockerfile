FROM python:3.12-alpine
WORKDIR /app
RUN pip install --no-cache-dir cryptography pyyaml
COPY server.py /app/server.py
COPY ai-markdown.md /app/ai-markdown.md
COPY ai-templates.md /app/ai-templates.md
COPY app-guide.md /app/app-guide.md
EXPOSE 8000
CMD ["python", "/app/server.py"]
