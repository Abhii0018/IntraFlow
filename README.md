# IntraFlow

IntraFlow is an infrastructure management and real-time observability platform for Docker environments. It integrates **Configuration Management (Ansible & Puppet)**, **Infrastructure as Code (Terraform)**, a containerized **Nginx** web tier, and an **Express.js API** engine to deliver sub-second container telemetry, workload orchestration, and automated network self-healing.

## Features

- **Configuration Management**: Automated host preparation and multi-node orchestration via Ansible playbooks and Puppet manifests.
- **Infrastructure as Code (IaC)**: Declarative Nginx web tier lifecycle management with Terraform.
- **Live Telemetry & Workload Metrics**: Real-time CPU, RAM, Network I/O, Block I/O, and PID metrics straight from Docker cgroups.
- **Container Lifecycle Controls**: Start, Stop, and Restart containers directly from a modern web dashboard.
- **Automated Network Self-Healing**: Rescues orphaned containers stuck on missing overlay or Swarm networks.
- **Integrated Terminal Logs**: Live stdout/stderr streaming with timestamps and 1-click clipboard copy.
- **Full JSON Inspection**: Detailed container configuration and environment variable inspection.

## Architecture & DevOps Pipeline

```text
[ Ansible / Puppet ]  --->  [ Terraform (IaC) ]  --->  [ Docker Engine Daemon ]
(Config Management)          (Nginx Container)              (Container Workloads)
                                    |                                 |
                                    v                                 v
                             Nginx (Port 8080) <------- Express API (Port 3000)
                             Dashboard Web SPA          Live Telemetry & Controls
```

## Prerequisites

- Docker Engine & Docker Desktop
- Terraform v1.0+
- Node.js 18+ & npm
- Ansible (optional, for automated host provisioning)
- Puppet (optional, for declarative manifest enforcement)

## Getting Started

### Option A: Automated Provisioning via Ansible (Recommended)

Run the automated configuration playbook to verify host prerequisites, install backend dependencies, and apply Terraform infrastructure:

```bash
cd ansible
ansible-playbook playbook.yml
```

### Option B: Manual Setup

#### 1. Start the Backend Telemetry Engine
```bash
cd backend
npm install
node server.js
```
The API listens on `http://localhost:3000`.

#### 2. Provision the Web Tier with Terraform
```bash
terraform init
terraform apply -auto-approve
```
View provisioned outputs:
```bash
terraform output
```

#### 3. Access the Dashboard
Open [http://localhost:8080](http://localhost:8080) in your web browser.

## Configuration Management (Ansible & Puppet)

- **Ansible Playbook**: `ansible/playbook.yml` — Multi-task automation covering host verification, Docker daemon health checks, backend npm configuration, and Terraform execution.
- **Ansible Inventory**: `ansible/inventory.ini` — Defines local deployment targets and remote staging/production nodes.
- **Puppet Manifest**: `puppet/manifests/site.pp` — Declarative resource state declaring package requirements (`curl`, `git`, `docker`), service states, file permissions, and directory structures.

## API Endpoints

| Endpoint | Method | Description |
| :--- | :--- | :--- |
| `/api/health` | `GET` | API availability and uptime |
| `/api/system/info` | `GET` | Docker host hardware specs & daemon versions |
| `/api/system/config-management` | `GET` | Status of Ansible playbooks and Puppet manifests |
| `/api/containers` | `GET` | Inventory of all containers and current state |
| `/api/stats` | `GET` | Live resource telemetry snapshot |
| `/api/containers/:id/logs` | `GET` | Recent stdout/stderr container logs |
| `/api/containers/:id/inspect` | `GET` | Full container JSON configuration |
| `/api/containers/:id/start` | `POST` | Start a container (with network auto-repair) |
| `/api/containers/:id/stop` | `POST` | Stop a container |
| `/api/containers/:id/restart` | `POST` | Restart a container |

## Project Structure

```text
.
├── ansible/                  # Ansible Playbooks, Inventory & Roles
│   ├── ansible.cfg
│   ├── inventory.ini
│   ├── playbook.yml
│   └── roles/
├── puppet/                   # Puppet Manifests & Module Specifications
│   ├── Puppetfile
│   └── manifests/site.pp
├── backend/                  # Node.js Express REST Middleware
│   ├── package.json
│   └── server.js
├── website/                  # IntraFlow Single Page Application (SPA)
│   └── index.html
├── docker-compose.yml        # Docker Compose configuration fallback
├── main.tf                   # Terraform Docker resource definitions
├── variables.tf              # Terraform input variables
├── outputs.tf                # Terraform output variables
└── README.md
```
