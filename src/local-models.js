// Public, downloadable Ollama library models. Keep cloud aliases and custom
// registries out of the installer; users may add other local models in Ollama.
export const modelCatalog = [
  {
    id: "qwen2.5-coder:3b",
    label: "Qwen 2.5 Coder",
    size: "~2 ГБ",
    note: "Лёгкая модель для кода",
  },
  {
    id: "qwen3.5:4b",
    label: "Qwen 3.5",
    size: "~3–4 ГБ",
    note: "Компактная модель для кода и объяснений",
  },
  {
    id: "devstral-small-2:24b",
    label: "Devstral Small 2",
    size: "~15 ГБ",
    note: "Для задач по нескольким файлам",
  },
  {
    id: "qwen3-coder:30b",
    label: "Qwen 3 Coder",
    size: "~19 ГБ",
    note: "Для мощных компьютеров",
  },
];

export async function* jsonLines(body) {
  if (!body) throw Error("Missing stream");
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      const lines = pending.split("\n");
      pending = lines.pop();
      if (pending.length > 65536) throw Error("Invalid stream record");
      for (const line of lines) {
        if (line.length > 65536) throw Error("Invalid stream record");
        if (line.trim()) yield JSON.parse(line);
      }
      if (done) {
        if (pending.trim()) yield JSON.parse(pending);
        break;
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
