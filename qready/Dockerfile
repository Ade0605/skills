# Starrdam Q-Platform hosted demo: the Q-Console, the API, Q-Scan on a fixed sample estate, and Q-Lab.
#   docker build -t q-platform .
#   docker run -p 8080:8080 -e PUBLIC_HOST=localhost q-platform
# Debian 13 (trixie) ships OpenSSL 3.5, which Q-Lab needs for ML-KEM and ML-DSA in TLS.
FROM python:3.13-slim-trixie

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=8080
WORKDIR /app
COPY pyproject.toml README.md ./
COPY qready ./qready
# Building behind a TLS-inspecting proxy? Put its CA certificate in deploy/extra-ca/ as a .pem file.
COPY deploy/extra-ca /tmp/extra-ca
RUN set -e; for f in /tmp/extra-ca/*.pem; do [ -s "$f" ] && export PIP_CERT="$f"; done; \
    pip install --no-cache-dir . \
    && python -c "import ssl; assert ssl.OPENSSL_VERSION_INFO >= (3, 5), ssl.OPENSSL_VERSION" \
    && rm -rf /tmp/extra-ca

# The sample estate visitors can scan: fictional code and server configs, no keys.
COPY tests/fixtures/code /srv/estate/payments-gateway
COPY examples/tls/edge /srv/estate/web-edge
COPY examples/tls/edge-fixed /srv/estate/web-edge-fixed
COPY examples/tls/edge-rollback /srv/estate/web-edge-rollback
COPY examples/ssh/bastion /srv/estate/albion-bastion
COPY examples/jwks/login /srv/estate/albion-login
COPY examples/pgp/repo /srv/estate/albion-packages
COPY examples/tls/albion-api /srv/estate/albion-api
COPY examples/k8s/cluster /srv/estate/albion-cluster
COPY examples/java/payments /srv/estate/albion-payments
COPY examples/windows/albion-agent /srv/estate/albion-agent
COPY examples/android/albion-wallet /srv/estate/albion-wallet
# Q-Device: the fictional RC-7 firmware update package, built here because it holds a freshly made
# (fictional) device private key, which is never committed. Visitors see findings, not files.
COPY examples/firmware/build_image.py /tmp/build_image.py
RUN python /tmp/build_image.py /srv/estate/rc7-firmware && rm /tmp/build_image.py
# Q-Supply: Albion's fictional suppliers on a demo register, built by examples/qrbd/albion_supply_demo.py.
COPY examples/qrbd/albion /srv/supply

RUN useradd --system --uid 10001 --home /data qplatform && mkdir -p /data && chown qplatform /data
USER qplatform
EXPOSE 8080
# PUBLIC_HOST: the host name visitors use, for example demo.example.com (comma-separate several).
CMD ["sh", "-c", "set -- ; for h in $(echo \"${PUBLIC_HOST:?set PUBLIC_HOST to the demo host name}\" | tr ',' ' '); do set -- \"$@\" --public \"$h\"; done; exec qr serve --workspace /data --scan-root /srv/estate --supply /srv/supply --bind 0.0.0.0 --port \"$PORT\" \"$@\""]
