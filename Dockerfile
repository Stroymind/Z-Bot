FROM python:3.12-slim AS builder
RUN apt-get update && apt-get install -y --no-install-recommends git nodejs ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY . .
RUN python assemble.py && node --check web/app.js && node --check web/share-inbox.js && node --check web/share-sw.js && node --check web/oauth-consent.js && python -m json.tool web/manifest.webmanifest >/dev/null && node --check web/zone-attachment-relay.mjs && node tests/native-import.mjs && python -m unittest discover -s tests -v
FROM python:3.12-slim
WORKDIR /app
COPY --from=builder /app/server.py /app/server.py
COPY --from=builder /app/reader_ui.py /app/reader_ui.py
COPY --from=builder /app/attachment_inbox.py /app/attachment_inbox.py
COPY --from=builder /app/zone_oauth.py /app/zone_oauth.py
COPY --from=builder /app/web /app/web
COPY --from=builder /app/upstream-commit.txt /app/upstream-commit.txt
RUN useradd --system --uid 10001 appuser
USER appuser
ENV PORT=10000
CMD ["python","server.py"]
