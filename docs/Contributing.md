# Engineering Contribution Standards

## Workflow & Quality Gates

All internal engineering teams and partner integrators submitting changes to **ForgeBox Enterprise Platform** must adhere to the following quality gates before merge:

1. **Type Safety**: `npm run lint` (`tsc --noEmit`) must pass with zero warnings or errors.
2. **Automated Verification**: `npm run test` and `npm run build` must succeed cleanly.
3. **Security Hygiene**: Never commit secrets, API tokens, or customer credentials. All environment templates must remain free of live keys.
4. **Module Boundaries**: Keep UI feature modules isolated under `frontend/modules/` and backend services structured under `backend/`.

## Pull Request Checklist

- [ ] Updated affected documentation in `docs/` when changing architecture or APIs
- [ ] Added or updated unit tests in `tests/`
- [ ] Verified Docker multi-stage build compatibility (`Dockerfile`)
- [ ] Verified bilingual `FR / EN` localization keys in `frontend/shared/i18n.tsx`
