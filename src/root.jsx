import { useEffect } from "react";
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
} from "react-router";
import PropTypes from "prop-types";
import { HelmetProvider } from "react-helmet-async";
import { ThemeProvider } from "./components/ThemeContext";
import stylesheet from "./index.css?url";

// eslint-disable-next-line react-refresh/only-export-components
export function links() {
  return [{ rel: "stylesheet", href: stylesheet }];
}

const faviconLinks = [
  ["apple-touch-icon", "57x57", "/favicon/apple-icon-57x57.png"],
  ["apple-touch-icon", "60x60", "/favicon/apple-icon-60x60.png"],
  ["apple-touch-icon", "72x72", "/favicon/android-icon-72x72.png"],
  ["apple-touch-icon", "76x76", "/favicon/apple-icon-76x76.png"],
  ["apple-touch-icon", "114x114", "/favicon/apple-icon-114x114.png"],
  ["apple-touch-icon", "120x120", "/favicon/apple-icon-120x120.png"],
  ["apple-touch-icon", "144x144", "/favicon/apple-icon-144x144.png"],
  ["apple-touch-icon", "152x152", "/favicon/apple-icon-152x152.png"],
  ["apple-touch-icon", "180x180", "/favicon/apple-icon-180x180.png"],
  ["icon", "192x192", "/favicon/android-icon-192x192.png"],
  ["icon", "32x32", "/favicon/favicon-32x32.png"],
  ["icon", "96x96", "/favicon/favicon-96x96.png"],
  ["icon", "16x16", "/favicon/favicon-16x16.png"],
];

function loadScript(src) {
  const script = document.createElement("script");
  script.async = true;
  script.src = src;
  document.head.appendChild(script);
}

function initializeAnalytics() {
  if (!window.fbq) {
    const fbq = function () {
      if (fbq.callMethod) fbq.callMethod.apply(fbq, arguments);
      else fbq.queue.push(arguments);
    };
    Object.assign(fbq, { push: fbq, loaded: true, version: "2.0", queue: [] });
    window.fbq = fbq;
    window._fbq ??= fbq;
    fbq("init", "1892472114290298");
    fbq("track", "PageView");
    loadScript("https://connect.facebook.net/en_US/fbevents.js");
  }

  if (!window.clarity) {
    window.clarity = function () {
      (window.clarity.q ??= []).push(arguments);
    };
    loadScript("https://www.clarity.ms/tag/l83viysl8p");
  }
}

export function Layout({ children }) {
  useEffect(initializeAnalytics, []);

  return (
    <html lang="en">
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta name="msapplication-TileColor" content="#ffffff" />
        <meta name="msapplication-TileImage" content="/ms-icon-144x144.png" />
        <meta name="theme-color" content="#ffffff" />
        <meta name="msvalidate.01" content="C20558CF315F1A1B394D6CBB420F8740" />
        {faviconLinks.map(([rel, sizes, href]) => (
          <link key={href} rel={rel} sizes={sizes} href={href} />
        ))}
        <link rel="manifest" href="/favicon/manifest.json" />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <noscript>
          <img
            height="1"
            width="1"
            style={{ display: "none" }}
            src="https://www.facebook.com/tr?id=1892472114290298&ev=PageView&noscript=1"
            alt=""
          />
        </noscript>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return (
    <HelmetProvider>
      <ThemeProvider>
        <Outlet />
      </ThemeProvider>
    </HelmetProvider>
  );
}

export function ErrorBoundary() {
  return (
    <main>
      <h1>Something went wrong</h1>
      <p>The page could not be loaded.</p>
    </main>
  );
}

Layout.propTypes = {
  children: PropTypes.node.isRequired,
};
