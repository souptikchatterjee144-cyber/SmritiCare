# SmritiCare

**A gentle digital companion for elderly care, memory engagement, and family connection.**

SmritiCare is a web-based elderly-care project designed to provide a calm, accessible digital experience for older adults and help families stay connected with their loved ones. It brings together orientation support, cognitive engagement activities, and a family-facing dashboard in one project.

> **Purpose:** Support meaningful engagement and connection. SmritiCare is not a medical device and does not replace professional medical advice, diagnosis, treatment, or personal care.

## Overview

The project includes an elderly-friendly welcome and orientation experience, memory-based activities, pattern-matching games, language-selection support, and a family dashboard for viewing engagement information.

## Key Features

- **Elder-friendly interface:** A warm, readable interface designed with older adults in mind.
- **Orientation and welcome page:** A reassuring welcome experience with accessible controls.
- **Memory Lane activity:** A reminiscence-oriented activity intended to encourage recall and engagement.
- **Pattern Matching game:** A visual pattern activity for cognitive engagement.
- **Accessibility controls:** Adjustable text sizes and a high-contrast display mode.
- **Language selection:** A dedicated language-selection experience, including support intended for North Eastern Region (NER) languages.
- **Family Care Portal:** A family dashboard for viewing activity and engagement information and staying connected through memories.
- **Progress and engagement tracking:** Backend endpoints record sessions and provide progress and engagement summaries.
- **Adaptive difficulty:** The backend adjusts activity difficulty using reminiscence and pattern scores.

## Project Structure

```text
SmritiCare/
├── FRONTED/
│   ├── index.html
│   ├── family-dashboard.html
│   ├── game.html
│   ├── pattern-game.html
│   ├── language-selector.html
│   ├── regional-language.html
│   ├── locales/
│   ├── images/
│   └── sw.js
├── BACKEND/
│   ├── functions/
│   │   ├── index.js
│   │   └── package.json
│   ├── cloudflare-worker/
│   │   ├── src/
│   │   └── package.json
│   ├── database-schema.json
│   └── database.rules.json
├── PUBLIC/
└── README.md
```

## Technology Stack

**Frontend**
- HTML5
- CSS3
- JavaScript

**Backend and data**
- Node.js
- Firebase Realtime Database
- Firebase Cloud Functions
- Firebase Admin SDK
- Express
- Cloudflare Workers (serverless API option)

## Getting Started

### 1. Clone the repository

```bash
git clone https://github.com/souptikchatterjee144-cyber/SmritiCare.git
cd SmritiCare
```

### 2. Run the frontend locally

You can serve the frontend folder with a local web server. For example, if Python is installed:

```bash
python -m http.server 8000
```

Then open:

```text
http://localhost:8000/FRONTED/
```

### 3. Set up the Firebase Functions backend

Make sure Node.js 20 and the Firebase CLI are installed. Configure the project with your own Firebase project before deploying.

```bash
cd BACKEND/functions
npm install
firebase login
firebase use --add
npm run serve
```

To deploy the Functions after configuring Firebase:

```bash
npm run deploy
```

### 4. Set up the Cloudflare Worker (optional deployment path)

Make sure Wrangler is installed and configure the required Worker environment secrets. The Worker expects a Firebase service-account configuration in the `FIREBASE_SERVICE_ACCOUNT` secret. Never commit service-account credentials or private keys to this repository.

```bash
cd BACKEND/cloudflare-worker
npm install
npx wrangler dev
```

Deploy after configuring the Worker environment:

```bash
npx wrangler deploy
```

## Backend API

The backend provides the following API routes:

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/save-session` | Save a game session and update adaptive progress and engagement data. |
| `GET` | `/api/get-progress` | Retrieve a patient's progress information. |
| `GET` | `/api/engagement-summary` | Retrieve engagement information for the family dashboard. |

The API is designed to use Firebase Realtime Database. Configure the Firebase project and deployment environment before using these endpoints.

## Privacy and Responsible Use

- Use only authorized, appropriately protected data when testing or deploying the project.
- Do not commit passwords, API keys, Firebase service-account files, or other secrets.
- Treat engagement scores as application-generated indicators, not as clinical assessments.
- Obtain appropriate consent before collecting or storing personal information.

## Project Status

SmritiCare is an evolving project. Features, integrations, and deployment requirements may change as development continues. Please review the source code and configure your own services before deploying it.

## Copyright & Ownership

**SmritiCare**  
Copyright © 2026 Souptik Chatterjee. All Rights Reserved.

This project and its source code are the intellectual property of the copyright owner.

No permission is granted to copy, modify, distribute, reproduce, publish, or commercially use this project without prior written permission from the copyright owner, except where applicable law or GitHub's platform terms provide otherwise.

For permission or licensing inquiries, please contact the copyright owner.
