import http from 'node:http';
import path from 'node:path';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import {
  moderateStoryPhonePayload,
  verifyFirebaseBearerToken,
} from './lib/storyPhoneModeration.ts';
import {
  fetchYouTubeSuggestions,
  lookupYouTubeTrackMeta,
  searchYouTubeTracks,
} from './lib/youtubeSearch.ts';

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

async function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '12mb' }));

  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (err && typeof err === 'object' && 'type' in err && req.path.startsWith('/api/')) {
      const errType = String((err as { type?: string }).type || '');
      if (errType === 'entity.too.large') {
        res.status(413).json({
          error:
            'Fichiers trop volumineux pour la vérification. Réduisez la taille de la photo ou de la vidéo.',
        });
        return;
      }
      if (errType === 'entity.parse.failed') {
        res.status(400).json({ error: 'Requête JSON invalide.' });
        return;
      }
    }
    next(err);
  });

  app.post('/api/moderate/story-phone', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const uid = await verifyFirebaseBearerToken(req.headers.authorization);
    if (!uid) {
      res.status(401).json({ error: 'Authentification requise pour vérifier les médias.' });
      return;
    }

    const result = await moderateStoryPhonePayload(req.body, process.env.GEMINI_API_KEY);
    res.status(result.status).json(result.body);
  });

  app.get('/api/youtube/search', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'public, max-age=300');
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId.trim() : '';
    if (videoId) {
      const meta = await lookupYouTubeTrackMeta(videoId);
      res.status(200).json({ track: meta });
      return;
    }

    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const isSuggestOnly =
      req.query.suggest === '1' || req.query.suggest === 'true';

    if (isSuggestOnly) {
      if (!q || q.length < 2) {
        res.status(200).json({ suggestions: [] });
        return;
      }
      const suggestions = await fetchYouTubeSuggestions(q);
      res.status(200).json({ suggestions });
      return;
    }

    if (!q || q.length < 2) {
      res.status(200).json({ tracks: [], suggestions: [], limited: false });
      return;
    }

    const result = await searchYouTubeTracks(q);
    res.status(200).json(result);
  });

  const httpServer = http.createServer(app);

  if (IS_PROD) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        allowedHosts: ['.run.app', 'localhost', '127.0.0.1'],
        ws: { server: httpServer },
        watch: process.env.DISABLE_HMR === 'true' ? null : {},
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void createApp();
