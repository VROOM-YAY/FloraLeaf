// Step 1 of the save-on-exit check: make an edit and return at once, before the
// autosave timer fires. The test runner then quits the app, which must save it.
// Run with: tests/run.ps1 -Name savequit -Data exit, then -Name savecheck -Data exit -Keep
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const { store, ops, defaults } = window.__fl;
  document.querySelector('.hero .btn.primary').click();
  await wait(400);
  store.update((p) => { p.name = 'Exit test'; });
  ops.addClipOfType('text', { name: 'Text', text: defaults.defaultText('Written just before closing') }, 3);
  return { id: store.getState().project.id, unsavedAtQuit: store.getState().saveStatus === 'unsaved' };
})()
