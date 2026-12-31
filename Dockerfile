FROM python:3.13-slim
RUN useradd --system --uid 1500 hourshelf && install -d -o hourshelf /data
COPY app /app
ENV HOURSHELF_DATA=/data PYTHONDONTWRITEBYTECODE=1
USER hourshelf
VOLUME /data
EXPOSE 8080
HEALTHCHECK CMD python3 -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8080/healthz', timeout=3)"
CMD ["python3", "/app/server.py"]
