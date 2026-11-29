# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `tsrs` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.

## Deploy (hosting publik untuk submit Ammora)

App ini Vite SPA statis — `npm run build` menghasilkan `dist/`.

**Vercel (direkomendasikan):**
- `npm i -g vercel && vercel` di folder ini, atau import repo GitHub ini di vercel.com → framework preset: Vite → deploy.
- Tidak perlu env var; RPC publik sudah baked-in (`https://sepolia-rpc.giwa.io`).

**GitHub Pages:**
- Push repo ini ke GitHub, lalu deploy `dist/` (mis. via GitHub Actions `actions/upload-pages-artifact` + `actions/deploy-pages`, atau `npm run build` lalu publish folder `dist`).
- Vite base default `/` — untuk Pages project site, set `base: '/<repo>/'` di `vite.config.ts` sebelum build.

Setelah dapat URL publik: tes connect wallet (MetaMask/Rabby, GIWA Sepolia 91342) → Discover → buat token / buy / sell kecil → baru submit link ke Ammora.
