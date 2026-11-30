import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './ui/App';
import * as store from './model/store';
import * as ops from './model/ops';
import * as defaults from './model/defaults';
import * as time from './model/time';
import * as media from './analysis/media';
import * as tools from './analysis/tools';
import * as exporter from './engine/export';
import * as compositor from './engine/compositor';
import * as effects from './engine/effects';
import * as audioGraph from './engine/audioGraph';
import * as text from './engine/text';
import * as smart from './ai/smart';
import * as vision from './ai/vision';
import * as templates from './ui/templates';
import * as userTemplates from './ui/userTemplates';
import * as settings from './model/settings';
import * as gif from './engine/gif';
import * as appApi from './ui/App';
import * as motion from './engine/motion';
import * as motionPresets from './engine/motionPresets';
import * as motionModel from './model/motion';
import { engine } from './engine/preview';

createRoot(document.getElementById('root')!).render(<App />);

// Test hook for automated checks in development builds only. Tests must use these
// instances: importing a module again can load a second copy with its own caches.
if (import.meta.env.DEV) {
  Object.assign(window, {
    __fl: { store, ops, defaults, time, media, tools, exporter, compositor, effects, audioGraph, text, smart, vision, templates, userTemplates, settings, gif, app: appApi, motion, motionPresets, motionModel, engine, assetFromFile: media.assetFromFile },
  });
}
