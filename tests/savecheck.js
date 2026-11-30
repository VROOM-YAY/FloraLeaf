// Step 2 of the save-on-exit check: the project edited just before quitting is on disk,
// and the app remembers it was open so it can reopen it next time.
(async () => {
  const d = window.floraleaf;
  const list = await d.listProjects();
  const p = list.find((x) => x.name === 'Exit test');
  const settings = await d.getSettings();
  return {
    saved: !!p,
    hasText: !!p?.clips.some((c) => c.text?.text === 'Written just before closing'),
    rememberedAsOpen: !!p && settings.lastProjectId === p.id,
    reopenSettingOn: settings.reopenLast !== false,
  };
})()
