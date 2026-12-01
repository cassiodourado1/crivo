# Contêiner do servidor do M7 (contexto de build: raiz do repositório).
#   docker build -f apps/servidor/Dockerfile -t validador-servidor .
# Imagem oficial do Playwright na mesma versão do projeto (Chromium e dependências do sistema).
FROM mcr.microsoft.com/playwright:v1.65.1-noble

# A imagem traz Node 26; o projeto declara Node 22. Instala o Node 22.22.0 oficial, com
# verificação do SHA-256 publicado em nodejs.org, e o pnpm da versão do projeto.
ARG NODE_VERSION=22.22.0
RUN set -eu; \
    ARCH="$(dpkg --print-architecture | sed 's/amd64/x64/')"; \
    FILE="node-v${NODE_VERSION}-linux-${ARCH}.tar.gz"; \
    cd /tmp; \
    curl -fsSLO "https://nodejs.org/dist/v${NODE_VERSION}/${FILE}"; \
    curl -fsSLO "https://nodejs.org/dist/v${NODE_VERSION}/SHASUMS256.txt"; \
    grep " ${FILE}\$" SHASUMS256.txt | sha256sum -c -; \
    tar -xzf "${FILE}" -C /usr/local --strip-components=1 --no-same-owner; \
    rm -f "${FILE}" SHASUMS256.txt; \
    /usr/local/bin/node --version; \
    /usr/local/bin/npm install -g pnpm@10.34.9

ENV PATH=/usr/local/bin:$PATH
WORKDIR /app
# O serviço escreve no app e no volume de dados como usuário sem privilégios.
# Um volume nomeado vazio copia esta posse ao ser montado pela primeira vez.
RUN chown pwuser:pwuser /app \
    && install -d -o pwuser -g pwuser -m 0700 /dados
COPY --chown=pwuser:pwuser . .
USER pwuser
RUN pnpm install --frozen-lockfile && pnpm build
ENV VALIDADOR_DADOS=/dados \
    VALIDADOR_HOST=0.0.0.0 \
    NODE_NO_WARNINGS=1
EXPOSE 8080
CMD ["node", "apps/servidor/scripts/servidor.ts"]
