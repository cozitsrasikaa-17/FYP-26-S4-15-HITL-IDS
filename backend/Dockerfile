FROM python:3.14-slim
WORKDIR /app
COPY requirements.txt .
RUN python -m pip install --no-cache-dir -r requirements.txt
COPY Main.py auth.py database.py reviews.py dashboard.py ./
CMD ["sh", "-c", "exec python -m uvicorn Main:app --host 0.0.0.0 --port ${PORT:-8000}"]
