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
# --proxy-headers : derrière le proxy de l'hébergeur (Render, etc.), on lit la vraie adresse IP du visiteur
# (pour la limite d'essais) et le schéma https (pour HSTS). N'expose pas ce conteneur sans proxy devant.
CMD ["sh", "-c", "python -m uvicorn serveur.main:app --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers --forwarded-allow-ips='*'"]
