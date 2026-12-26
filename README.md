# Sukhä

Tienda online, punto de venta y panel de administración de Sukhä, marca de ropa femenina. Astro + Hono sobre Cloudflare (plan gratuito) con D1 y KV.

- `apps/frontend`: Astro en Workers. Tienda y panel (`/admin`). Reenvía `/api/*` al backend por service binding.
- `apps/backend`: Worker con Hono + Drizzle + Zod. D1 (`DB`), KV para fotos (`IMAGENES`), Resend y Mercado Pago.

| Tienda | Inicio del panel |
| --- | --- |
| ![Listado de la tienda](docs/capturas/tienda.jpg) | ![Inicio del panel](docs/capturas/inicio.jpg) |
| **Cobrar en el local** | **Productos** |
| ![Punto de venta](docs/capturas/cobrar.jpg) | ![Productos del panel](docs/capturas/productos.jpg) |

Capturas con ventas y stock de ejemplo.

## Instalación

Solo hace falta Node y `npm`; la cuenta de Cloudflare es para desplegar, no para desarrollar.

```sh
npm install
cp apps/backend/.dev.vars.example apps/backend/.dev.vars   # secretos locales
npm run db:migrate     # base D1 local
npm run db:seed        # talles y configuración inicial
npm run dev:backend    # terminal 1
npm run dev:frontend   # terminal 2 → http://localhost:4321
```

Crear el admin (pide la contraseña por teclado) y entrar en `/admin/login`:

```sh
npm run admin:crear -w @sukha/backend -- local tu@email.com "Tu Nombre"
```

## Comandos útiles

```sh
npm run check                   # tipos + build del frontend
npm test -w @sukha/backend      # tests del backend
npm run e2e -w @sukha/frontend  # recorrido de la clienta (TIENDA_URL=...)
```

## Deploy

Siempre el backend primero. Staging: `npm run deploy:staging -w @sukha/backend` y luego `-w @sukha/frontend`. Producción: `npm run deploy` en cada uno. `.github/workflows` tiene `deploy.yml` y `migrar.yml` para automatizarlo.

## Más

- [docs/OPERACION.md](docs/OPERACION.md): secretos, primer deploy, MiCorreo, precios de envío, admin de producción, entornos.
- [docs/API.md](docs/API.md): contratos de la API.
- [docs/PLAN-TIENDA.md](docs/PLAN-TIENDA.md): decisiones de diseño de la tienda.
