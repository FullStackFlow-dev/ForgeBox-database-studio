# ==============================================================================
# ForgeBox Isolated Python / Jupyter Kernel Gateway Image
# Used by docker-compose.dev.yml and docker-compose.prod.yml (--profile notebooks)
# ==============================================================================
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    HOME=/home/forgebox

RUN useradd -m -u 1000 -s /bin/bash forgebox && \
    mkdir -p /workspace /opt/forgebox_packages && \
    chown -R forgebox:forgebox /workspace /opt/forgebox_packages /home/forgebox

RUN pip install --no-cache-dir \
    ipython==8.31.0 \
    ipykernel==6.29.5 \
    jupyter_kernel_gateway==3.0.1 \
    numpy==2.2.1 \
    pandas==2.2.3 \
    matplotlib==3.10.0

COPY backend/python_runtime/kernel_worker.py /opt/forgebox/kernel_worker.py
RUN chown forgebox:forgebox /opt/forgebox/kernel_worker.py

USER forgebox
WORKDIR /workspace

EXPOSE 8888

HEALTHCHECK --interval=20s --timeout=5s --retries=3 \
  CMD python3 -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8888/api/status')" || exit 1

CMD ["jupyter", "kernelgateway", "--KernelGatewayApp.ip=0.0.0.0", "--KernelGatewayApp.port=8888"]
