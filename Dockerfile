# syntax=docker/dockerfile:1
# The tooling compose-dev.yaml runs the server and the editor with: the repository is
# bind-mounted and dependencies live in a volume. EPSq itself ships as EPSq Desktop (ADR-0034).
FROM node:22-alpine AS dev
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable
WORKDIR /app
