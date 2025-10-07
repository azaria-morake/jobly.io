# Jobly.io

Jobly.io is a smart resume optimization and job recommendation platform designed to help candidates **beat Applicant Tracking Systems (ATS)**. Users upload their resumes and paste a job description; the system then refines the resume using AI to ensure it passes ATS filters and recommends job roles ranked by compatibility.

---

## 🧩 Overview

Jobly.io uses a **Generator–Discriminator AI pipeline** to transform resumes into ATS-optimized versions. Once analyzed, the system provides:

* Resume optimization feedback.
* Ranking-based job recommendations.
* Guidance on areas where users are more likely to succeed.

---

## ⚙️ Tech Stack

| Layer             | Technologies                                                                                         |
| ----------------- | ---------------------------------------------------------------------------------------------------- |
| Frontend          | ![Flutter](https://img.shields.io/badge/Flutter-02569B?logo=flutter\&logoColor=white)                |
| Backend           | ![Firebase](https://img.shields.io/badge/Firebase-FFCA28?logo=firebase\&logoColor=black)             |
| Functions Runtime | ![Node.js](https://img.shields.io/badge/Node.js-339933?logo=node.js\&logoColor=white)                |
| Database          | ![Firestore](https://img.shields.io/badge/Cloud%20Firestore-FFCA28?logo=firebase\&logoColor=black)   |
| Authentication    | ![Firebase Auth](https://img.shields.io/badge/Firebase%20Auth-FFCA28?logo=firebase\&logoColor=black) |
| AI Model          | Gemini API (Resume Generator + Discriminator)                                                        |

---

## 🧠 How It Works

1. **User Inputs**

   * Paste job description.
   * Upload or paste initial resume.

2. **AI Processing**

   * The Generator AI optimizes the resume.
   * The Discriminator AI evaluates it against ATS criteria.
   * The process repeats until the resume passes or max iterations are reached.

3. **Recommendations**

   * User receives a refined resume.
   * Job suggestions ranked by compatibility.

---

## 🗂️ Project Structure

```
jobly/
├── functions/                # Cloud Functions for backend logic
│   ├── index.js              # Main entry file (AI logic + Firestore integration)
│   ├── package.json
│   └── node_modules/
├── jobly-firebase/           # Firebase configuration
│   ├── firestore.rules
│   ├── firestore.indexes.json
│   ├── firebase.json
│   └── apphosting.emulator.yaml
└── flutterflow/              # Frontend build and design
```

---

## 🔧 Setup & Deployment

### 1. Install Firebase CLI

```bash
npm install -g firebase-tools
firebase login
```

### 2. Initialize Firestore & Functions

```bash
firebase init firestore
firebase init functions
```

### 3. Install Dependencies

```bash
cd functions
npm install
```

### 4. Set Environment Variables

```bash
firebase functions:config:set gemini.key="YOUR_GEMINI_API_KEY"
```

### 5. Deploy to Firebase

```bash
firebase deploy --only functions
```

---

## 🧱 Firestore Collections

| Collection | Purpose                                                 |
| ---------- | ------------------------------------------------------- |
| `users`    | Stores user profile and authentication data             |
| `resumes`  | Stores user-submitted resumes and AI-optimized versions |
| `jobs`     | Stores job descriptions and ranked recommendation data  |
| `feedback` | Stores AI feedback and user ratings                     |

---

## 🧩 FlutterFlow Integration

* Connect the **Firebase project** from the FlutterFlow dashboard.
* Enable:

  * Authentication (Email/Password)
  * Firestore
  * Cloud Functions (for resume AI pipeline)

---

## 📄 License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.

---

## 🧭 Author

**Jobly.io Team**
Developed by Azaria, Ntokozo and Thabiso.
Focused on building AI-driven tools that bridge opportunity and technology.
