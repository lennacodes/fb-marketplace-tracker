(function () {
  "use strict";

  const fileInput = document.getElementById("import-file");
  const status = document.getElementById("status");

  fileInput.addEventListener("change", async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
      const text = await file.text();
      const data = JSON.parse(text);

      if (!data.items || typeof data.items !== "object") {
        status.textContent = "Invalid backup file — missing items data.";
        status.className = "status error";
        return;
      }

      const result = await browser.runtime.sendMessage({
        type: "IMPORT_DATA",
        items: data.items,
      });

      status.textContent = `Imported ${result.imported} items, skipped ${result.skipped}.`;
      status.className = "status success";
    } catch (err) {
      status.textContent = "Could not read file. Make sure it's a valid JSON backup.";
      status.className = "status error";
    }

    fileInput.value = "";
  });
})();
