FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    MES_BLOCS_DB=/data/donnees.db
WORKDIR /app

COPY serveur/requirements.txt serveur/requirements.txt
RUN pip install --no-cache-dir -r serveur/requirements.txt

# l'appli (HTML/CSS/JS) et le serveur ; la base de données vit dans le volume /data
COPY index.html confidentialite.html app.js sw.js manifest.json style.css blocs.css extras.css design.css ./
COPY js js
COPY icons icons
COPY serveur serveur

RUN useradd --system --create-home focusflow && mkdir /data && chown focusflow /data
USER focusflow
VOLUME /data
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=3s CMD python -c "import urllib.request as u; u.urlopen('http://localhost:8000/api/sante')" || exit 1
# Derrière le proxy de l'hébergeur : MES_BLOCS_PROXY=1 (voir render.yaml). On ne fait PAS confiance à tout X-Forwarded-For.
CMD ["sh", "-c", "python -m uvicorn serveur.main:app --host 0.0.0.0 --port ${PORT:-8000}"]
