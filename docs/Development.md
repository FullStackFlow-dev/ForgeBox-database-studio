# Development Guide

## Project Conventions

- **Frontend Modules**: Every domain capability lives under `frontend/modules/<domain>` (`connections`, `explorer`, `sql-editor`, `modeling`, `ai`, `administration`).
- **Backend Services**: Business logic, SQL execution, Oracle Thin connectivity, ETL orchestration, catalog discovery, and AI integration reside under `backend/`.
- **Type Safety**: Strict TypeScript compilation is enforced across `frontend/`, `backend/`, `server.ts`, and `tests/`.

## Common Commands

```bash
# Start full-stack dev server (port 3000)
npm run dev

# Run TypeScript type check
npm run lint

# Run automated unit tests
npm run test

# Build optimized production bundle
npm run build
```

## Internationalization (FR / EN)

All UI labels are localized in `frontend/shared/i18n.tsx` with automatic persistence in `localStorage`. New UI controls must register keys for both English (`en`) and French (`fr`).
