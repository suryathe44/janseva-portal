# Contributing to JanSeva Portal

Thank you for contributing to **JanSeva Portal**!

## Development Workflow
1. Fork the repository and create a feature branch from `master`.
2. Install dependencies:
   ```bash
   cd backend && npm install
   cd ../frontend && npm install
   ```
3. Run builds and tests before opening a Pull Request:
   ```bash
   cd backend && npm run build && npm test
   cd ../frontend && npm run build
   ```

## Standards
- Never commit real citizen PII, `.env` files, or private keys.
- Preserve Hindi (`hi`) and English (`en`) localization and WCAG 2.2 AA accessibility.
- Add Vitest regression tests for any new API routes or security fixes.
