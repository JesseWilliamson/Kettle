// New workspaces start empty. These tests need a selected note and linked neighbours.
module.exports = async function seedChatVault(page) {
  const { first, sample } = await import("../vault.ts");
  await page.addInitScript(({ files, id }) => {
    localStorage.setItem("slate:personal:notes", JSON.stringify(files));
    localStorage.setItem("slate:session:personal", JSON.stringify({ id }));
  }, { files: sample(), id: first });
};
