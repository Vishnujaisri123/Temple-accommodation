import React from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router-dom';
import { AppShell } from './App';
import { getSeoMetadataForPath } from './seo/routeMeta';

export function render(url: string, origin: string, forceNoindex: boolean) {
  const html = renderToString(
    <React.StrictMode>
      <StaticRouter location={url}>
        <AppShell />
      </StaticRouter>
    </React.StrictMode>
  );
  const seo = getSeoMetadataForPath(url, origin, forceNoindex);
  return { html, seo };
}
