// src/main/ipc/index.ts
import { registerStoreIpc } from './store';
import { registerGitIpc } from './git';
import { registerDialogIpc } from './dialog';
import { registerSessionIpc } from './session';
import { registerDiffIpc } from './diff';
import { registerPrIpc } from './pr';
import { registerToolkitIpc } from './toolkit';
import { registerFsIpc } from './fs';
import { registerDevServerIpc } from './devserver';
import { registerVoiceIpc } from './voice';
import { registerSkillsIpc } from './skills';
import { registerToolGuideIpc } from './tool-guide';

export function registerAllIpc(): void {
  registerStoreIpc();
  registerGitIpc();
  registerDialogIpc();
  registerSessionIpc();
  registerDiffIpc();
  registerPrIpc();
  registerToolkitIpc();
  registerFsIpc();
  registerDevServerIpc();
  registerVoiceIpc();
  registerSkillsIpc();
  registerToolGuideIpc();
}
