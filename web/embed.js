const demo = document.getElementById("demo");
const fileInput = document.getElementById("host-file");
const url = new URL("./", location.href);
url.searchParams.set("embed", "1");
url.searchParams.set("src", "sample.rbxlx");
document.getElementById("example-url").textContent =
  `<iframe title="Play a place" src="${url.href.replaceAll("&", "&amp;")}"
        allow="autoplay; fullscreen" width="800" height="500"></iframe>`;
url.searchParams.set("parentOrigin", location.origin);
demo.addEventListener("load", () => { fileInput.disabled = false; });
demo.src = url.href;
fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  fileInput.value = "";
  if (!file) return;
  const bytes = await file.arrayBuffer();
  demo.contentWindow.postMessage({ type: "place-player:open", name: file.name, bytes }, url.origin, [bytes]);
});
document.getElementById("example-binary").textContent =
  `// iframe src: ${new URL("./", url).href}?embed=1&parentOrigin=https%3A%2F%2Fyour-site.example
// Run after the iframe loads.
const bytes = await file.arrayBuffer();
iframe.contentWindow.postMessage(
  { type: "place-player:open", name: file.name, bytes },
  "${url.origin}", [bytes]
);`;
