# EchoSpace Server

Backend modular, infraestrutura Docker e Terraform/OCI para o **EchoSpace** (1.ª Fase: Registo, Autenticação própria no servidor, Perfil, Echos geoespaciais com energia, Moderação e Workers).

## Estrutura do Projeto

- `Dockerfile` — Build multi-stage Node/TypeScript para API e Worker.
- `docker-compose.yml` — Ambiente de desenvolvimento (PostgreSQL+PostGIS, Redis, API e Worker).
- `docker-compose.prod.yml` — Ambiente de produção com Caddy (HTTPS automático) e portas internas protegidas.
- `.env.example` — Variáveis de ambiente e parâmetros de negócio (energia, raios, sessões, bloqueios).
- `infra/postgres/init.sql` — Esquema SQL inicial com extensão PostGIS, tabelas, índices e constraints.
- `infra/caddy/Caddyfile` — Reverse proxy com TLS automático e headers de segurança.
- `infra/terraform/oci/` — Provisionamento automático na Oracle Cloud Infrastructure (VCN, Subnet, NSG, Compute Ubuntu + `cloud-init.yaml`).
- `scripts/bootstrap.sh` — Script manual de bootstrap caso já exista uma VM Ubuntu.
- `src/` — Esqueleto modular da API REST e Workers.

## Arranque Rápido Local

```bash
cp .env.example .env
docker compose up -d --build
curl http://localhost:3000/api/v1/health
```

## Provisionamento Automático na Oracle Cloud (OCI)

```bash
cd infra/terraform/oci
cp terraform.tfvars.example terraform.tfvars
# Preencher compartment_ocid, availability_domain, ubuntu_image_ocid, repo_url e domain
terraform init
terraform apply
```
