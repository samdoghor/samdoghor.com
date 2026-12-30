# Hi there 👋🏿

This is my personal portfolio/website

## Live

[Samuel, Doghor](https://samdoghor.com) - website

[Blog Admin Page](https://app.samdoghor.com) - website

[Blog Admin Repo](https://github.com/samdoghor/simple-blog) - repo

Built with [Vite-React](https://vitejs.dev/), [TailwindCSS](https://tailwindcss.com/) and hosted frontend, backend & Database with [Vercel](https://vercel.com/).

## Spotify setup

Set `SPOTIFY_CLIENT_ID` and `SPOTIFY_CLIENT_SECRET` in `.env.local` and run `npm run dev`. Register `http://127.0.0.1:3000/api/spotify/callback` in your Spotify app, then open `http://127.0.0.1:3000/api/spotify/authorize` and approve access.

In Vercel Production, set the same two variables plus `SPOTIFY_REFRESH_TOKEN` from the `refreshToken` field in `.spotify.local/tokens.json`. Keep all three server-side and redeploy after changing them. Use a separate Spotify grant for ongoing local use.

Production caches playback and tokens in memory per function instance. A warm instance can use a rotated token, but a cold start uses the configured token. If Spotify rotates, expires, or revokes the token, authorize again locally, replace `SPOTIFY_REFRESH_TOKEN` in Vercel, and redeploy. The rotation notice in the Vercel logs contains no credentials.

## Marketplace setup

Marketplace files are kept in a private S3 bucket and are never placed in `public/`, Git, or the browser bundle. The included Vercel functions verify Paystack payments and return a presigned S3 URL that expires after 15 minutes.

Set the variables in `.env.example` in the Vercel project settings. Use a dedicated AWS IAM user or role with only `s3:HeadObject` and `s3:GetObject` access to the marketplace bucket. Keep `PAYSTACK_SECRET_KEY`, AWS credentials, and S3 object keys server-side; do not prefix them with `VITE_`.

Upload each product as one protected bundle, for example:

```text
marketplace/wellhead-model/v1/wellhead-model.zip
```

The bundle can contain multiple formats such as `.sldprt`, `.step`, `.nwd`, `.dwg`, `.dxf`, and documentation. Add the product to `src/marketplaceProducts.js`, then configure its matching `PRODUCT_<ID>_S3_KEY` environment variable.

<!-- Built with [Vite-React](https://vitejs.dev/), [Three JS](https://threejs.org/), [TailwindCSS](https://tailwindcss.com/) and hosted frontend with [Vercel](https://vercel.com/) while backend & Database with [Render](https://render.com/). -->

<!-- ![My Portfolio](frontend/public/img/portfolio.png) -->

![Alt text](image-new.png)

## Connect with me

[![Instagram Badge](https://img.shields.io/badge/-samdoghor-%09%23483D8B?style=for-the-badge&logo=instagram&logoColor=white&link=https://instagram.com/samdoghor)](https://instagram.com/samdoghor)
[![Twitter Badge](https://img.shields.io/badge/-samdoghor-%09%23483D8B?style=for-the-badge&logo=twitter&logoColor=white&link=https://twitter.com/samdoghor)](https://twitter.com/samdoghor)
[![Linkedin Badge](https://img.shields.io/badge/-samdoghor-%09%23483D8B?style=for-the-badge&logo=linkedin&logoColor=white&link=https://linkedin.com/in/samdoghor)](https://linkedin.com/in/samdoghor)

## Attribution

Inspired by [Segun Adebayo](https://github.com/segunadebayo/adebayosegun.com)
