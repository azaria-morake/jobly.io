#!/bin/env/bash

curl -X POST https://us-central1-jobly-3fcc0.cloudfunctions.net/optimizeResume \
  -H "Content-Type: application/json" \
  -d '{
    "uid": "test_user_015",
    "resume": "Software Engineer skilled in React, Node.js, and Firebase.",
    "job_description": "We are hiring a developer with strong backend logic and AI integration experience."
  }' | jq
