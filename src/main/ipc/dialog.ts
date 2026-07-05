// src/main/ipc/dialog.ts
import { ipcMain, dialog, BrowserWindow } from 'electron';
import { DialogChannels } from '../../shared/ipc-channels';

export function registerDialogIpc(): void {
  ipcMain.handle(DialogChannels.PICK_FOLDER, async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender) ?? undefined;
    const result = await dialog.showOpenDialog(win!, {
      properties: ['openDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return result.filePaths[0];
  });
}
