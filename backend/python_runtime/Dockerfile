# ==============================================================================
# ForgeBox Isolated Python / Jupyter Kernel Gateway Image
# Deployable as a private service on Railway and via docker-compose.*
# ==============================================================================
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HOME=/home/forgebox \
    PORT=8888 \
    FORGEBOX_PY_ENV=/opt/forgebox_packages

RUN useradd -m -u 1000 -s /bin/bash forgebox && \
    mkdir -p /workspace /opt/forgebox_packages/site-packages /home/forgebox/.ipython/profile_default/startup && \
    chown -R forgebox:forgebox /workspace /opt/forgebox_packages /home/forgebox

# Core Jupyter Kernel Gateway runtime (pinned)
RUN pip install --no-cache-dir \
    ipython==8.31.0 \
    ipykernel==6.29.5 \
    jupyter_kernel_gateway==3.0.1 \
    numpy==2.2.1 \
    pandas==2.2.3 \
    matplotlib==3.10.0

# Pre-install google-genai>=3.2.0 into the isolated user site-packages directory
RUN pip install --no-cache-dir --target=/opt/forgebox_packages/site-packages "google-genai>=3.2.0" && \
    chown -R forgebox:forgebox /opt/forgebox_packages

COPY backend/python_runtime/kernel_worker.py /opt/forgebox/kernel_worker.py
COPY backend/python_runtime/ipython_startup.py /home/forgebox/.ipython/profile_default/startup/00_forgebox_colab.py
RUN chown forgebox:forgebox /opt/forgebox/kernel_worker.py /home/forgebox/.ipython/profile_default/startup/00_forgebox_colab.py

USER forgebox
WORKDIR /workspace

EXPOSE 8888

HEALTHCHECK --interval=20s --timeout=5s --start-period=15s --retries=3 \
  CMD sh -c 'python3 -c "import os, urllib.request; urllib.request.urlopen(\"http://127.0.0.1:\" + os.environ.get(\"PORT\", \"8888\") + \"/api/status\")"' || exit 1

CMD ["sh", "-c", "exec jupyter kernelgateway --KernelGatewayApp.ip=0.0.0.0 --KernelGatewayApp.port=${PORT:-8888}"]
