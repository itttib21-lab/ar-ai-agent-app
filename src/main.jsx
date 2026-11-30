import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowDownToLine,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Braces,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  File,
  FileCode2,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  Info,
  LayoutPanelLeft,
  Link2,
  PanelRight,
  Plus,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  SquareTerminal,
  X,
} from "lucide-react";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import {
  initialFiles,
  safePath,
  shareable,
  language,
  readFolder,
  readText,
  writeToFolder,
  diffLines,
} from "./project.js";
import { jsonLines, modelCatalog } from "./local-models.js";
import {
  importTabReply,
  prepareTabRequest,
  tabReplyLimit,
} from "./arena-tab.js";
import "./style.css";

const commands = [
  ["/arena", "Передать задачу в открытую вкладку Arena.ai"],
  ["/model", "Выбрать или скачать модель"],
  ["/files", "Прикрепить файлы проекта"],
  ["/new", "Начать новый чат"],
  ["/help", "Показать команды"],
];
const maxExtraFiles = 7;

const introActions = [
  {
    icon: Code2,
    label: "Объясни этот файл",
    prompt: "Объясни, что делает текущий файл.",
  },
  {
    icon: FilePlus2,
    label: "Создай новый файл",
    prompt: "Создай файл src/utils.ts с полезной функцией форматирования даты.",
  },
  {
    icon: Sparkles,
    label: "Предложи улучшения",
    prompt: "Предложи улучшения для текущего файла.",
  },
];
const stamp = () => new Date().toLocaleTimeString("ru-RU");
const owns = (files, path) => Object.hasOwn(files, path);
function ArenaMark({ size = 22 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M16 3.8 28.2 25h-5.9L16 14.1 9.7 25H3.8L16 3.8Z"
        fill="currentColor"
      />
      <path
        d="M16 19.1 19.5 25h-7L16 19.1Z"
        fill="currentColor"
        opacity=".66"
      />
    </svg>
  );
}
function FileIcon({ path, size = 15 }) {
  const ext = path.split(".").pop();
  if (["ts", "tsx", "js", "jsx"].includes(ext))
    return (
      <span
        className={"type-icon " + (["ts", "tsx"].includes(ext) ? "ts" : "js")}
      >
        {["ts", "tsx"].includes(ext) ? "TS" : "JS"}
      </span>
    );
  const Icon =
    ext === "json"
      ? Braces
      : ext === "md"
        ? FileText
        : ext === "html"
          ? Code2
          : path === ".gitignore"
            ? FileCode2
            : File;
  return <Icon size={size} className={"icon-file ext-" + ext} />;
}
function IconButton({ label, children, ...props }) {
  return (
    <button
      type="button"
      className="icon-button"
      title={label}
      aria-label={label}
      {...props}
    >
      {children}
    </button>
  );
}
function buildTree(paths) {
  const root = {};
  for (const path of [...paths].sort((a, b) => a.localeCompare(b))) {
    let node = root;
    const parts = path.split("/");
    parts.forEach((part, i) => {
      if (!Object.hasOwn(node, part))
        Object.defineProperty(node, part, {
          value: i === parts.length - 1 ? path : Object.create(null),
          enumerable: true,
        });
      node = node[part];
    });
  }
  return root;
}
function Tree({
  node,
  prefix = "",
  depth = 0,
  collapsed,
  toggle,
  active,
  open,
  dirty,
}) {
  return Object.entries(node)
    .sort(
      ([a, av], [b, bv]) =>
        Number(typeof av === "string") - Number(typeof bv === "string") ||
        a.localeCompare(b),
    )
    .map(([name, value]) => {
      const isFile = typeof value === "string",
        path = prefix + name,
        closed = collapsed.has(path);
      return (
        <React.Fragment key={path}>
          <button
            title={path}
            className={
              "tree-row " + (isFile && active === path ? "selected" : "")
            }
            style={{ paddingLeft: 13 + depth * 18 }}
            onClick={() => (isFile ? open(path) : toggle(path))}
          >
            {isFile ? (
              <>
                <span className="tree-indent" />
                <FileIcon path={path} />
              </>
            ) : (
              <>
                {closed ? (
                  <ChevronRight size={13} />
                ) : (
                  <ChevronDown size={13} />
                )}{" "}
                {closed ? (
                  <Folder size={15} className="folder-icon" />
                ) : (
                  <FolderOpen size={15} className="folder-icon" />
                )}
              </>
            )}
            <span className="tree-label">{name}</span>
            {dirty(path) && <i className="dirty" />}
          </button>
          {!isFile && !closed && (
            <Tree
              node={value}
              prefix={path + "/"}
              depth={depth + 1}
              {...{ collapsed, toggle, active, open, dirty }}
            />
          )}
        </React.Fragment>
      );
    });
}
const tokenRE =
  /(\/\/[^\n]*|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\b(?:import|from|export|const|let|function|return|true|false|null|async|await|new|if|else)\b|\b\d+(?:\.\d+)?\b|\b[\w$]+(?=\s*\()|\b[\w$]+(?=\s*:))/g;
function Paint({ line }) {
  return line.split(tokenRE).map((v, i) => {
    if (i % 2 === 0) return v;
    const type = v.startsWith("//")
      ? "comment"
      : /^['"`]/.test(v)
        ? "string"
        : /^(true|false|null|\d)/.test(v)
          ? "number"
          : /^(import|from|export|const|let|function|return|async|await|new|if|else)$/.test(
                v,
              )
            ? "keyword"
            : /^\s*:/.test(line.slice(line.indexOf(v) + v.length))
              ? "property"
              : "call";
    return (
      <span key={i} className={"syntax-" + type}>
        {v}
      </span>
    );
  });
}
function Scanner() {
  return (
    <div className="scanner" aria-hidden="true">
      <svg viewBox="0 0 300 136">
        <defs>
          <pattern
            id="grid"
            width="16"
            height="16"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M16 0H0V16"
              fill="none"
              stroke="#284945"
              strokeOpacity=".55"
            />
          </pattern>
          <radialGradient id="fade">
            <stop stopColor="white" />
            <stop offset="1" stopColor="black" />
          </radialGradient>
          <mask id="gridFade">
            <ellipse cx="150" cy="68" rx="144" ry="68" fill="url(#fade)" />
          </mask>
          <linearGradient id="plate" x2="100%" y2="100%">
            <stop stopColor="#122e2c" />
            <stop offset="1" stopColor="#101a20" />
          </linearGradient>
        </defs>
        <rect
          width="300"
          height="136"
          fill="url(#grid)"
          mask="url(#gridFade)"
        />
        <g fill="none" stroke="#335e56">
          <circle cx="150" cy="68" r="54" strokeDasharray="2 5" />
          <circle cx="150" cy="68" r="45" opacity=".55" />
          <path d="M28 68h46l18-18h18m80 36h18l18-18h46M150 2v12m0 108v12" />
          <path d="M94 107h15l11-11m62-55 11-11h14" opacity=".52" />
        </g>
        <g fill="#59dcb6">
          <circle cx="74" cy="68" r="2.4" />
          <circle cx="226" cy="68" r="2.4" />
          <circle cx="94" cy="107" r="1.6" opacity=".65" />
          <circle cx="207" cy="30" r="1.6" opacity=".65" />
        </g>
        <rect
          x="122"
          y="40"
          width="56"
          height="56"
          rx="15"
          fill="url(#plate)"
          stroke="#427d70"
        />
        <path d="m150 51 15 27h-7l-8-14-8 14h-7l15-27Z" fill="#68e5be" />
        <path d="m150 70 4.6 8h-9.2l4.6-8Z" fill="#68e5be" opacity=".65" />
      </svg>
    </div>
  );
}
function demoReply(prompt, path, content) {
  if (/созда|добавь.*файл|\bcreate\b/i.test(prompt)) {
    const target =
      prompt.match(
        /(?:[\w.-]+\/)*[\w-]+\.(?:tsx?|jsx?|json|md|html|css|py|txt)\b/i,
      )?.[0] || "notes.md";
    if (!shareable(target))
      return {
        message: "Этот путь нельзя использовать в предложении агента.",
        changes: [],
      };
    let value = "";
    if (/utils\.(ts|js)$/.test(target))
      value = `export function formatDate(date${target.endsWith(".ts") ? ": Date" : ""}, locale = 'ru-RU') {\n  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(date);\n}\n`;
    else if (target.endsWith(".md"))
      value =
        "# Заметки проекта\n\nОпишите здесь назначение проекта и следующие шаги.\n";
    else
      return {
        message:
          "Демо умеет создавать пример src/utils.ts и заметки в Markdown. Для файлов произвольного назначения подключите модель.",
        changes: [],
      };
    return {
      message: `Подготовил шаблон для ${target}. Проверьте изменения перед применением.`,
      changes: [{ path: target, content: value }],
    };
  }
  if (
    /улучш/i.test(prompt) &&
    path === "src/index.ts" &&
    content?.includes("status: 'online',") &&
    !content.includes("uptime:")
  )
    return {
      message:
        "Можно дополнить ответ сервера временем его работы. Это поможет при базовой диагностике.",
      changes: [
        {
          path,
          content: content.replace(
            "status: 'online',",
            "status: 'online',\n    uptime: process.uptime(),",
          ),
        },
      ],
    };
  if (
    /объяс|explain/i.test(prompt) &&
    path === "src/index.ts" &&
    content?.includes("app.get('/health'")
  )
    return {
      message:
        "Этот файл запускает сервер Express. Маршрут / возвращает приветствие в JSON, а /health сообщает, что сервер работает. Порт берётся из config.ts.",
      changes: [],
    };
  return {
    message:
      "Сейчас работает демо, а не языковая модель. Попробуйте объяснить исходный src/index.ts, создать src/utils.ts или запросить улучшения для примера. Для произвольных задач настройте API модели по инструкции в README.",
    changes: [],
  };
}

function App() {
  const [files, setFiles] = useState(initialFiles),
    [saved, setSaved] = useState(initialFiles),
    [project, setProject] = useState("arena-starter"),
    [source, setSource] = useState("demo"),
    [root, setRoot] = useState(null);
  const [active, setActive] = useState("src/index.ts"),
    [tabs, setTabs] = useState(["src/index.ts", "README.md"]),
    [collapsed, setCollapsed] = useState(new Set(["public"]));
  const [sidebar, setSidebar] = useState(() => window.innerWidth > 760),
    [chat, setChat] = useState(() => window.innerWidth > 530),
    [showOutput, setShowOutput] = useState(true),
    [search, setSearch] = useState(false),
    [query, setQuery] = useState(""),
    [modal, setModal] = useState(null),
    [newPath, setNewPath] = useState("");
  const [message, setMessage] = useState(""),
    [thread, setThread] = useState([]),
    [busy, setBusy] = useState(false),
    [writing, setWriting] = useState(false),
    [model, setModel] = useState({ mode: "demo", model: "Демо-режим" }),
    [attach, setAttach] = useState(true),
    [connecting, setConnecting] = useState(false),
    [providerTab, setProviderTab] = useState("ollama_remote"),
    [remoteOrigin, setRemoteOrigin] = useState(""),
    [remoteToken, setRemoteToken] = useState(""),
    [remoteOptions, setRemoteOptions] = useState(null),
    [remoteChoice, setRemoteChoice] = useState(""),
    [ollamaModels, setOllamaModels] = useState(null),
    [ollamaChoice, setOllamaChoice] = useState(""),
    [downloadState, setDownloadState] = useState(null),
    [extraFiles, setExtraFiles] = useState([]),
    [contextQuery, setContextQuery] = useState("");
  const [tabTask, setTabTask] = useState(""),
    [tabAttach, setTabAttach] = useState(true),
    [tabDraft, setTabDraft] = useState(null),
    [tabReply, setTabReply] = useState(""),
    [copyStatus, setCopyStatus] = useState("");
  const [review, setReview] = useState(null),
    [error, setError] = useState(""),
    [cursor, setCursor] = useState([1, 1]),
    [top, setTop] = useState(0),
    [left, setLeft] = useState(0);
  const [logs, setLogs] = useState(() => [
    { time: stamp(), text: "Рабочая среда готова.", kind: "good" },
    {
      time: stamp(),
      text: "Загружен пример проекта arena-starter.",
      kind: "normal",
    },
  ]);
  const editor = useRef(null),
    importInput = useRef(null),
    end = useRef(null),
    writeLock = useRef(false),
    projectVersion = useRef(0),
    downloadAbort = useRef(null),
    tabRequestArea = useRef(null);
  const content = owns(files, active) ? files[active] : "",
    lines = content.split("\n");
  const diff = useMemo(
    () => (review ? diffLines(review.before, review.content) : []),
    [review?.before, review?.content],
  );
  const [diffPage, setDiffPage] = useState(0);
  const pageSize = 160;
  const changed = (p) =>
    owns(files, p) && (!owns(saved, p) || files[p] !== saved[p]);
  function log(text, kind = "good") {
    setLogs((v) => [...v.slice(-79), { time: stamp(), text, kind }]);
  }
  useEffect(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then(setModel)
      .catch(() => {});
  }, []);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [thread, busy]);
  useEffect(() => {
    setTop(0);
    setLeft(0);
    setCursor([1, 1]);
    if (editor.current) {
      editor.current.scrollTop = 0;
      editor.current.scrollLeft = 0;
      editor.current.setSelectionRange(0, 0);
    }
  }, [active, project]);
  function open(path) {
    setTabs((t) => (t.includes(path) ? t : [...t, path]));
    setActive(path);
  }
  function close(path) {
    const index = tabs.indexOf(path);
    const next = tabs.filter((p) => p !== path);
    setTabs(next);
    if (active === path) setActive(next[Math.max(0, index - 1)] || "");
  }
  function toggle(path) {
    setCollapsed((s) => {
      const n = new Set(s);
      n.has(path) ? n.delete(path) : n.add(path);
      return n;
    });
  }
  function switchProject(name, items, kind, handle = null) {
    if (writeLock.current) {
      setError("Дождитесь завершения записи.");
      return;
    }
    if (
      Object.keys(files).some(changed) &&
      !window.confirm("Есть несохранённые правки. Открыть другую папку?")
    )
      return;
    const paths = Object.keys(items).sort();
    const first =
      paths.find((p) => /\.(tsx?|jsx?|py|html|css)$/.test(p)) || paths[0] || "";
    projectVersion.current++;
    setProject(name);
    setSource(kind);
    setRoot(handle);
    setFiles(items);
    setSaved(items);
    setTabs(first ? [first] : []);
    setActive(first);
    setCollapsed(new Set());
    setModal(null);
    setThread([]);
    setExtraFiles([]);
    setTabDraft(null);
    setTabTask("");
    setTabReply("");
    setCopyStatus("");
    setReview(null);
    log(`Открыта папка ${name}. Файлов: ${paths.length}.`);
  }
  async function pickFolder() {
    setError("");
    try {
      if (!window.showDirectoryPicker)
        throw Error(
          "Запись в папку доступна в Chrome или Edge. Здесь можно импортировать копию.",
        );
      const handle = await window.showDirectoryPicker({ mode: "readwrite" });
      switchProject(handle.name, await readFolder(handle), "local", handle);
    } catch (e) {
      if (e.name === "AbortError") return;
      setError(
        e.name === "SecurityError"
          ? "Браузер блокирует доступ из встроенного окна. Откройте приложение в отдельной вкладке или импортируйте копию."
          : e.message,
      );
    }
  }
  async function importFolder(event) {
    const list = Array.from(event.target.files);
    event.target.value = "";
    if (!list.length) return;
    setError("");
    try {
      const name = list[0].webkitRelativePath.split("/")[0];
      const items = Object.create(null);
      for (const f of list.slice(0, 1800)) {
        const path = f.webkitRelativePath.split("/").slice(1).join("/");
        if (!safePath(path)) continue;
        if (Object.keys(items).length >= 400) break;
        const value = await readText(f);
        if (value !== null) items[path] = value;
      }
      switchProject(name, items, "copy");
    } catch (e) {
      setError(e.message);
    }
  }
  function showModal(type) {
    if (
      type === "arena-tab" &&
      !tabDraft &&
      !tabTask &&
      message.trim() &&
      !message.trim().startsWith("/")
    )
      setTabTask(message);
    if (type === "context") setContextQuery("");
    if (type === "arena") {
      setProviderTab(
        ["arena", "ollama"].includes(model.provider)
          ? model.provider
          : "ollama_remote",
      );
      setRemoteOrigin(model.remoteOrigin || "");
      setRemoteToken("");
      setRemoteOptions(null);
      setRemoteChoice("");
      setOllamaModels(null);
      setOllamaChoice("");
      setDownloadState(null);
      if (model.provider === "ollama") ollamaAction("list");
    }
    setError("");
    setNewPath("");
    setModal(type);
  }
  async function save(path = active) {
    if (!path || !changed(path) || writeLock.current) return;
    writeLock.current = true;
    setWriting(true);
    const value = files[path];
    try {
      if (root)
        await writeToFolder(
          root,
          path,
          value,
          owns(saved, path) ? saved[path] : undefined,
        );
      setSaved((s) => ({ ...s, [path]: value }));
      log(root ? `Записан на диск: ${path}` : `Сохранено в сеансе: ${path}`);
    } catch (e) {
      log(e.message, "error");
      setShowOutput(true);
    } finally {
      writeLock.current = false;
      setWriting(false);
    }
  }
  function createFile(event) {
    event.preventDefault();
    const path = newPath.trim();
    if (
      !safePath(path) ||
      owns(files, path) ||
      Object.keys(files).some(
        (p) => p.startsWith(path + "/") || path.startsWith(p + "/"),
      )
    ) {
      setError("Укажите новый путь внутри проекта, например src/utils.ts.");
      return;
    }
    setFiles((s) => ({ ...s, [path]: "" }));
    setCollapsed(
      (s) => new Set([...s].filter((p) => !path.startsWith(p + "/"))),
    );
    open(path);
    setModal(null);
    log(`Создан черновик: ${path}`);
  }
  function download() {
    if (!active) return;
    const url = URL.createObjectURL(
      new Blob([content], { type: "text/plain;charset=utf-8" }),
    );
    const a = document.createElement("a");
    a.href = url;
    a.download = active.split("/").pop();
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    log(`Экспорт: ${active}`);
  }
  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        save();
      }
      if (e.key === "Escape" && !connecting) {
        setModal(null);
        setReview(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  async function configureArena(event, disconnect = false) {
    event.preventDefault();
    if (connecting) return;
    const data = disconnect
      ? { disconnect: true }
      : { key: new FormData(event.currentTarget).get("key") };
    if (!disconnect) event.currentTarget.reset();
    setConnecting(true);
    setError("");
    try {
      const response = await fetch("/api/arena", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const status = await response.json();
      if (!response.ok) throw Error(status.error || "Ошибка подключения.");
      setModel(status);
      setModal(null);
      log(disconnect ? "Arena.ai отключена." : "Arena API подключён.");
    } catch (e) {
      setError(e.message || "Не удалось подключиться к Arena.ai.");
    } finally {
      setConnecting(false);
    }
  }
  async function remoteAction(action) {
    setConnecting(true);
    setError("");
    if (action === "list") {
      setRemoteOptions(null);
      setRemoteChoice("");
    }
    try {
      const response = await fetch("/api/ollama/remote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          action === "disconnect"
            ? { action }
            : {
                action,
                origin: remoteOrigin,
                token: remoteToken,
                model: remoteChoice,
              },
        ),
      });
      const result = await response.json();
      if (!response.ok)
        throw Error(result.error || "Не удалось подключиться к серверу.");
      if (action === "list") {
        setRemoteOptions(result.models);
        setRemoteChoice(
          result.models.includes(model.model)
            ? model.model
            : result.models[0] || "",
        );
      } else {
        setModel(result);
        setRemoteToken("");
        setModal(null);
        log(
          action === "disconnect"
            ? "Серверная модель отключена."
            : `Серверная модель: ${result.model} · ${result.remoteOrigin}`,
        );
      }
    } catch (e) {
      setError(e.message || "Не удалось подключиться к серверу.");
    } finally {
      setConnecting(false);
    }
  }
  async function pullModel(id) {
    if (downloadAbort.current) return;
    const controller = new AbortController();
    downloadAbort.current = controller;
    setConnecting(true);
    setError("");
    setDownloadState({ id, percent: null });
    try {
      const response = await fetch("/api/ollama/pull", {
        method: "POST",
        signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ model: id }),
      });
      if (!response.ok)
        throw Error(
          (await response.json()).error || "Не удалось скачать модель.",
        );
      let done = false;
      for await (const event of jsonLines(response.body)) {
        if (event.type === "error") throw Error(event.error);
        if (event.type === "done") {
          done = true;
          break;
        }
        setDownloadState({ id, percent: event.percent });
      }
      if (!done) throw Error("Загрузка не завершилась.");
      log(`Модель скачана: ${id}`);
      await ollamaAction("list", id);
    } catch (e) {
      if (!controller.signal.aborted)
        setError(e.message || "Не удалось скачать модель.");
    } finally {
      downloadAbort.current = null;
      setDownloadState(null);
      setConnecting(false);
    }
  }
  async function ollamaAction(action, preferred) {
    setConnecting(true);
    setError("");
    if (action === "list") {
      setOllamaModels(null);
      setOllamaChoice("");
    }
    try {
      const response = await fetch(
        action === "list" ? "/api/ollama/models" : "/api/ollama",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            action === "list"
              ? {}
              : action === "disconnect"
                ? { disconnect: true }
                : { model: ollamaChoice },
          ),
        },
      );
      const result = await response.json();
      if (!response.ok)
        throw Error(result.error || "Ошибка подключения к Ollama.");
      if (action === "list") {
        setOllamaModels(result.models);
        setOllamaChoice(
          result.models.includes(preferred || model.model)
            ? preferred || model.model
            : result.models[0] || "",
        );
      } else {
        setModel(result);
        setModal(null);
        log(
          action === "disconnect"
            ? "Ollama отключена."
            : `Подключена локальная модель: ${result.model}`,
        );
      }
    } catch (e) {
      setError(e.message || "Ошибка подключения к Ollama.");
    } finally {
      setConnecting(false);
    }
  }
  function runCommand(command) {
    setMessage("");
    if (command === "/arena") showModal("arena-tab");
    if (command === "/model") showModal(model.desktop ? "arena" : "commands");
    if (command === "/files") showModal("context");
    if (command === "/help") showModal("commands");
    if (command === "/new") setThread([]);
  }
  const contextPaths = [
    ...new Set([...(attach ? [active] : []), ...extraFiles]),
  ].filter((p) => owns(files, p) && shareable(p));
  function prepareArenaTab(event) {
    event.preventDefault();
    if (!tabTask.trim()) return;
    setTabDraft(
      prepareTabRequest({
        id: crypto.randomUUID(),
        task: tabTask.trim(),
        files,
        paths: tabAttach ? contextPaths : [],
      }),
    );
    setTabReply("");
    setCopyStatus("");
    setError("");
  }
  async function copyArenaTab() {
    try {
      await navigator.clipboard.writeText(tabDraft.request);
      setCopyStatus(
        "Скопировано. Вставьте запрос в открытой вкладке Arena.ai.",
      );
    } catch {
      tabRequestArea.current?.focus();
      tabRequestArea.current?.select();
      setCopyStatus("Запрос выделен. Нажмите Ctrl+C, чтобы скопировать.");
    }
  }
  function reviewArenaTab(event) {
    event.preventDefault();
    setError("");
    try {
      const result = importTabReply(tabReply, tabDraft, files);
      setThread((t) => [
        ...t,
        { role: "user", message: tabDraft.task },
        { ...result, role: "assistant", external: true },
      ]);
      setChat(true);
      setModal(null);
      setTabDraft(null);
      setTabTask("");
      setTabReply("");
      if (result.changes.length) {
        setDiffPage(0);
        setReview(result.changes[0]);
      }
    } catch (e) {
      setError(e.message);
    }
  }
  async function send(value = message) {
    const prompt = value.trim();
    if (!prompt || busy) return;
    if (commands.some(([command]) => command === prompt.toLowerCase())) {
      runCommand(prompt.toLowerCase());
      return;
    }
    const version = projectVersion.current;
    setBusy(true);
    setMessage("");
    setThread((t) => [...t, { role: "user", message: prompt }]);
    try {
      let reply;
      const context = contextPaths.map((path) => ({
        path,
        content: files[path].slice(0, 12001),
      }));
      if (model.mode === "ai") {
        const response = await fetch("/api/agent", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            prompt,
            provider: model.provider,
            model: model.model,
            connection: model.connection,
            files: context,
            active: contextPaths.includes(active) ? active : undefined,
          }),
        });
        reply = await response.json();
        if (!response.ok) throw Error(reply.error || "Ошибка API.");
      } else reply = demoReply(prompt, context[0]?.path, context[0]?.content);
      const changes = (reply.changes || [])
        .filter(
          (c) =>
            shareable(c.path) &&
            typeof c.content === "string" &&
            (!owns(files, c.path) || context.some((f) => f.path === c.path)) &&
            !Object.keys(files).some(
              (p) => p.startsWith(c.path + "/") || c.path.startsWith(p + "/"),
            ),
        )
        .map((c) => ({
          ...c,
          before: owns(files, c.path) ? files[c.path] : undefined,
        }));
      if (version === projectVersion.current)
        setThread((t) => [...t, { ...reply, changes, role: "assistant" }]);
    } catch (e) {
      if (version === projectVersion.current)
        setThread((t) => [
          ...t,
          {
            role: "assistant",
            message: e.message || "Не удалось отправить запрос.",
            changes: [],
          },
        ]);
    } finally {
      setBusy(false);
    }
  }
  function apply() {
    const { path, content: next, before } = review;
    const current = owns(files, path) ? files[path] : undefined;
    if (
      current !== before ||
      Object.keys(files).some(
        (p) => p.startsWith(path + "/") || path.startsWith(p + "/"),
      )
    ) {
      setReview({
        ...review,
        error:
          "Файл уже изменился после запроса. Сформируйте новое предложение.",
      });
      return;
    }
    setFiles((s) => ({ ...s, [path]: next }));
    setCollapsed(
      (s) => new Set([...s].filter((p) => !path.startsWith(p + "/"))),
    );
    open(path);
    setReview(null);
    log(
      `Правка принята в редактор: ${path}. Сохраните файл, чтобы записать её.`,
    );
  }
  function moveCursor() {
    const el = editor.current;
    if (!el) return;
    const parts = el.value.slice(0, el.selectionStart).split("\n");
    setCursor([parts.length, parts.at(-1).length + 1]);
  }
  function editorKeys(event) {
    if (event.key === "Tab") return;
    if (event.key === "Enter" && !event.ctrlKey && !event.metaKey) {
      const el = event.target;
      const start = el.selectionStart,
        line = content.slice(0, start).split("\n").at(-1);
      const indent =
        line.match(/^\s*/)[0] + (/[({[]$/.test(line.trimEnd()) ? "  " : "");
      if (!indent) return;
      event.preventDefault();
      setFiles((s) => ({
        ...s,
        [active]:
          content.slice(0, start) +
          "\n" +
          indent +
          content.slice(el.selectionEnd),
      }));
      requestAnimationFrame(() => {
        el.setSelectionRange(
          start + indent.length + 1,
          start + indent.length + 1,
        );
        moveCursor();
      });
    }
  }
  const paths = Object.keys(files),
    modeLabel =
      source === "demo"
        ? "Демо-проект"
        : source === "local"
          ? "Локальная папка"
          : "Импортированная копия";
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">
            <ArenaMark />
          </span>
          <span>
            Arena <strong>Studio</strong>
          </span>
          <span className="brand-divider" />
          <span className="workspace-label">Рабочая среда</span>
        </div>
        <div className="top-actions">
          <button
            className="open-button arena-connect tab-bridge-button"
            type="button"
            onClick={() => showModal("arena-tab")}
            aria-label="Открытая вкладка Arena.ai"
            title="Передать задачу во вкладку Arena.ai (/arena)"
            disabled={busy}
          >
            <ArrowUpRight size={15} /> <span>Вкладка Arena</span>
          </button>
          {model.desktop && (
            <button
              className="open-button arena-connect"
              type="button"
              onClick={() => showModal("arena")}
              disabled={busy}
              aria-label="Настройки модели"
              title="Настройки модели"
            >
              <Link2 size={16} /> <span>Модель</span>
              {model.mode === "ai" && <i className="status-dot" />}
            </button>
          )}
          <button
            className="open-button"
            onClick={() => showModal("folder")}
            disabled={busy || writing}
          >
            <FolderOpen size={16} /> <span>Открыть папку</span>
          </button>
          <span className="top-divider" />
          <IconButton
            label={chat ? "Скрыть агента" : "Показать агента"}
            onClick={() => setChat(!chat)}
          >
            <PanelRight size={18} />
          </IconButton>
        </div>
      </header>
      <div
        className={
          "workbench " +
          (!sidebar ? "no-sidebar " : "") +
          (!chat ? "no-chat" : "")
        }
      >
        {sidebar && (
          <aside className="explorer">
            <div className="section-head">
              <span>ПРОВОДНИК</span>
              <div>
                <IconButton
                  label="Поиск файлов"
                  onClick={() => {
                    setSearch(!search);
                    setQuery("");
                  }}
                >
                  <Search size={15} />
                </IconButton>
                <IconButton
                  label="Создать файл"
                  onClick={() => showModal("create")}
                >
                  <FilePlus2 size={16} />
                </IconButton>
              </div>
            </div>
            <div className="project-area">
              <button className="project-row" onClick={() => toggle("")}>
                <ChevronDown
                  size={14}
                  className={collapsed.has("") ? "rotate" : ""}
                />
                <Folder size={16} />
                <strong>{project}</strong>
                <span className="project-dot" title={modeLabel} />
              </button>
              {search && (
                <input
                  autoFocus
                  className="search"
                  placeholder="Имя файла…"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
              )}
              {!collapsed.has("") && (
                <div className="tree">
                  {paths.filter((p) =>
                    p.toLowerCase().includes(query.toLowerCase()),
                  ).length ? (
                    <Tree
                      node={buildTree(
                        paths.filter((p) =>
                          p.toLowerCase().includes(query.toLowerCase()),
                        ),
                      )}
                      collapsed={collapsed}
                      toggle={toggle}
                      active={active}
                      open={open}
                      dirty={changed}
                    />
                  ) : (
                    <p className="tree-empty">Нет файлов</p>
                  )}
                </div>
              )}
            </div>
            <div className="explorer-footer">
              <div className="workspace-card">
                <div className="workspace-card-icon">
                  <ShieldCheck size={17} />
                </div>
                <div>
                  <strong>{modeLabel}</strong>
                  <p>
                    {source === "local"
                      ? "Доступ к выбранной папке"
                      : source === "copy"
                        ? "Изменения только в сеансе"
                        : "Файлы для экспериментов"}
                  </p>
                </div>
              </div>
            </div>
          </aside>
        )}
        <main className="center">
          <div className="tabs-bar">
            {!sidebar && (
              <IconButton
                label="Показать проводник"
                onClick={() => setSidebar(true)}
              >
                <LayoutPanelLeft size={17} />
              </IconButton>
            )}
            <div className="tabs" role="tablist">
              {tabs.map((path) => (
                <div
                  key={path}
                  className={"tab " + (path === active ? "is-active" : "")}
                >
                  <button
                    className="tab-name"
                    role="tab"
                    aria-selected={path === active}
                    onClick={() => open(path)}
                  >
                    <FileIcon path={path} />
                    <span>{path.split("/").pop()}</span>
                  </button>
                  <IconButton
                    label={"Закрыть " + path}
                    onClick={() => close(path)}
                  >
                    {changed(path) ? <i className="dirty" /> : <X size={14} />}
                  </IconButton>
                </div>
              ))}
            </div>
            <div className="editor-tools">
              <IconButton
                label="Сохранить (Ctrl+S)"
                onClick={() => save()}
                disabled={!active || !changed(active) || writing}
              >
                <Save size={16} />
              </IconButton>
              <IconButton
                label="Скачать файл"
                onClick={download}
                disabled={!active}
              >
                <ArrowDownToLine size={16} />
              </IconButton>
              <IconButton
                label={sidebar ? "Скрыть проводник" : "Показать проводник"}
                onClick={() => setSidebar(!sidebar)}
              >
                <LayoutPanelLeft size={16} />
              </IconButton>
            </div>
          </div>
          {active ? (
            <>
              <div className="breadcrumbs">
                {active.split("/").map((part, i, a) => (
                  <React.Fragment key={i}>
                    {i > 0 && <ChevronRight size={13} />}
                    <span className={i === a.length - 1 ? "crumb-file" : ""}>
                      {i === a.length - 1 && <FileIcon path={active} />} {part}
                    </span>
                  </React.Fragment>
                ))}
              </div>
              <div className="editor-frame">
                <div className="gutter" aria-hidden="true">
                  <div style={{ transform: `translateY(${-top}px)` }}>
                    {lines.map((_, i) => (
                      <div
                        key={i}
                        className={cursor[0] === i + 1 ? "current" : ""}
                      >
                        {i + 1}
                      </div>
                    ))}
                  </div>
                </div>
                <div className="code-pane">
                  <div className="paint-wrap" aria-hidden="true">
                    <div
                      className="paint"
                      style={{ transform: `translate(${-left}px,${-top}px)` }}
                    >
                      {lines.map((line, i) => (
                        <div
                          className={
                            "code-line " +
                            (cursor[0] === i + 1 ? "current" : "")
                          }
                          key={i}
                        >
                          <Paint line={line} />
                          {"\u200b"}
                        </div>
                      ))}
                    </div>
                  </div>
                  <textarea
                    spellCheck="false"
                    aria-label={"Редактор " + active}
                    autoCapitalize="off"
                    autoComplete="off"
                    wrap="off"
                    className="code-input"
                    ref={editor}
                    value={content}
                    onChange={(e) => {
                      setFiles((s) => ({ ...s, [active]: e.target.value }));
                      moveCursor();
                    }}
                    onScroll={(e) => {
                      setTop(e.target.scrollTop);
                      setLeft(e.target.scrollLeft);
                    }}
                    onSelect={moveCursor}
                    onKeyDown={editorKeys}
                  />
                </div>
                <div className="minimap" aria-hidden="true">
                  {lines.slice(0, 45).map((line, i) => (
                    <div
                      key={i}
                      style={{
                        marginLeft: Math.min(
                          26,
                          (line.length - line.trimStart().length) * 2,
                        ),
                        width: Math.min(54, line.trim().length * 1.25),
                        opacity: line ? 1 : 0,
                      }}
                    />
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="empty-editor">
              <ArenaMark size={68} />
              <p>Откройте файл в проводнике</p>
              <button
                onClick={() => showModal("create")}
                className="secondary-button"
              >
                <Plus size={15} /> Новый файл
              </button>
            </div>
          )}
          <section className={"output " + (!showOutput ? "output-closed" : "")}>
            <div className="output-head">
              <button onClick={() => setShowOutput(!showOutput)}>
                <SquareTerminal size={15} /> ВЫВОД
              </button>
              <IconButton
                label={showOutput ? "Свернуть вывод" : "Развернуть вывод"}
                onClick={() => setShowOutput(!showOutput)}
              >
                {showOutput ? <X size={15} /> : <ChevronDown size={15} />}
              </IconButton>
            </div>
            {showOutput && (
              <div
                className="console"
                ref={(el) => {
                  if (el) el.scrollTop = el.scrollHeight;
                }}
              >
                {logs.map((item, i) => (
                  <div key={i}>
                    <span className="timestamp">{item.time}</span>
                    <span className={"log-symbol " + item.kind}>
                      {item.kind === "good" ? (
                        <Check size={13} />
                      ) : item.kind === "error" ? (
                        <Info size={13} />
                      ) : (
                        <ChevronRight size={13} />
                      )}
                    </span>
                    <span>{item.text}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </main>
        {chat && (
          <aside className="agent">
            <div className="agent-header">
              <div className="agent-symbol">
                <Sparkles size={17} />
              </div>
              <div className="agent-heading">
                <strong>Агент Arena</strong>
                <span>
                  <i />{" "}
                  {model.provider === "arena"
                    ? "Arena.ai · API"
                    : model.provider === "ollama"
                      ? "Ollama · локально"
                      : model.provider === "ollama_remote"
                        ? "Ollama · на сервере"
                        : model.mode === "demo"
                          ? "Демо-режим"
                          : "ИИ подключён"}
                </span>
              </div>
              <IconButton
                label="Новый чат"
                onClick={() => {
                  setThread([]);
                  setMessage("");
                }}
                disabled={busy}
              >
                <Plus size={18} />
              </IconButton>
              <IconButton label="Скрыть чат" onClick={() => setChat(false)}>
                <PanelRight size={17} />
              </IconButton>
            </div>
            <div className="agent-body">
              {thread.length === 0 ? (
                <div className="welcome">
                  <Scanner />
                  <div className="welcome-kicker">
                    <span /> ПОМОЩНИК В РЕДАКТОРЕ
                  </div>
                  <h1>Что будем создавать?</h1>
                  <p>
                    Попросите меня написать код, объяснить файл или предложить
                    изменения в проекте.
                  </p>
                  <div className="suggestions">
                    <div className="suggestion-label">БЫСТРЫЙ СТАРТ</div>
                    {introActions.map(({ icon: Icon, label, prompt }) => (
                      <button key={label} onClick={() => send(prompt)}>
                        <span className="suggestion-icon">
                          <Icon size={15} />
                        </span>
                        <span>{label}</span>
                        <ArrowUpRight size={14} className="suggestion-arrow" />
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="thread" aria-live="polite">
                  {thread.map((item, i) => (
                    <div className={"message " + item.role} key={i}>
                      {item.role === "assistant" && (
                        <div className="message-label">
                          <Sparkles size={14} />{" "}
                          {item.external
                            ? "Ответ из вкладки Arena.ai"
                            : "Агент Arena"}
                        </div>
                      )}
                      <div className="message-text">{item.message}</div>
                      {item.changes?.map((c) => (
                        <button
                          className="proposal"
                          key={c.path}
                          onClick={() => {
                            setDiffPage(0);
                            setReview(c);
                          }}
                        >
                          <FileIcon path={c.path} />
                          <span>{c.path}</span>
                          <ArrowRight size={14} />
                        </button>
                      ))}
                    </div>
                  ))}
                  {busy && (
                    <div className="thinking">
                      <Sparkles size={15} /> Готовлю ответ…
                    </div>
                  )}
                  <div ref={end} />
                </div>
              )}
            </div>
            <div className="agent-bottom">
              <form
                className="composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  send();
                }}
              >
                {message.trim().startsWith("/") && !busy && (
                  <div className="command-menu" aria-label="Команды агента">
                    {commands
                      .filter(([command]) =>
                        command.startsWith(message.trim().toLowerCase()),
                      )
                      .map(([command, description]) => (
                        <button
                          className="command-item"
                          type="button"
                          key={command}
                          onClick={() => runCommand(command)}
                        >
                          <code>{command}</code>
                          <span>{description}</span>
                        </button>
                      ))}
                  </div>
                )}
                <textarea
                  aria-label="Задача для агента"
                  placeholder="Задача для агента или / для команд…"
                  value={message}
                  maxLength={8000}
                  onChange={(e) => setMessage(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.shiftKey &&
                      !e.nativeEvent.isComposing
                    ) {
                      e.preventDefault();
                      send();
                    }
                  }}
                />
                <div className="composer-bottom">
                  <button
                    type="button"
                    className={"attachment " + (!attach ? "detached" : "")}
                    title={
                      attach
                        ? "Убрать текущий файл из запроса"
                        : "Добавить текущий файл в запрос"
                    }
                    aria-pressed={attach}
                    disabled={!active || !shareable(active)}
                    onClick={() => setAttach(!attach)}
                  >
                    {active && attach && shareable(active) ? (
                      <>
                        <FileIcon path={active} />
                        <span>{active.split("/").pop()}</span>
                      </>
                    ) : (
                      <>
                        <Plus size={14} />
                        <span>Без файла</span>
                      </>
                    )}
                  </button>
                  <button
                    className="attachment context-button"
                    type="button"
                    onClick={() => showModal("context")}
                    aria-label="Файлы контекста"
                    title="Файлы контекста (/files)"
                  >
                    <Plus size={13} /> {contextPaths.length}
                  </button>
                  <button
                    className="send"
                    type="submit"
                    title="Отправить"
                    aria-label="Отправить"
                    disabled={!message.trim() || busy}
                  >
                    <ArrowUp size={17} />
                  </button>
                </div>
              </form>
              <p className="chat-note">
                <ShieldCheck size={13} />{" "}
                {model.mode === "ai" && contextPaths.length > 0
                  ? model.provider === "ollama"
                    ? "Файлы обрабатываются на этом компьютере"
                    : model.provider === "ollama_remote"
                      ? `Файлы отправляются: ${model.remoteOrigin}`
                      : "Прикреплённые файлы передаются модели"
                  : "Изменения только с вашего согласия"}
              </p>
            </div>
          </aside>
        )}
      </div>
      <footer className="statusbar">
        <div>
          <span className="status-mode">
            <span className="status-dot" /> {modeLabel}
          </span>
          <span className="status-separator" />
          <span className="status-project">
            <Folder size={13} /> {project}
          </span>
          <span>
            <FileText size={13} /> {paths.length} файлов
          </span>
        </div>
        <div>
          {active && (
            <>
              <span>
                Стр {cursor[0]}, стлб {cursor[1]}
              </span>
              <span>UTF-8</span>
              <span className="status-lang">{language(active)}</span>
            </>
          )}
          <span className="status-online" title="Агент">
            <Sparkles size={13} /> Arena
          </span>
        </div>
      </footer>
      {modal === "arena-tab" && (
        <div className="overlay" onClick={() => setModal(null)}>
          <section
            className="dialog bridge-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bridge-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dialog-head">
              <span className="agent-symbol">
                <ArrowUpRight size={19} />
              </span>
              <h2 id="bridge-title">Открытая вкладка Arena.ai</h2>
              <IconButton label="Закрыть" onClick={() => setModal(null)}>
                <X size={18} />
              </IconButton>
            </div>
            <p>
              Работает с вашим открытым чатом без ключа и без локальной модели.
              Вкладки изолированы: вы сами переносите запрос и ответ, Studio не
              читает ваш аккаунт.
            </p>
            {!tabDraft ? (
              <form onSubmit={prepareArenaTab}>
                <label htmlFor="bridge-task">1. Задача для Arena.ai</label>
                <textarea
                  id="bridge-task"
                  autoFocus
                  rows={3}
                  value={tabTask}
                  maxLength={8000}
                  required
                  placeholder="Например: добавь обработку ошибок…"
                  onChange={(e) => setTabTask(e.target.value)}
                />
                <label className="bridge-check">
                  <input
                    type="checkbox"
                    checked={tabAttach}
                    onChange={(e) => setTabAttach(e.target.checked)}
                  />{" "}
                  Включить выбранные файлы ({contextPaths.length})
                </label>
                {tabAttach && contextPaths.length > 0 && (
                  <p className="bridge-files">{contextPaths.join(" · ")}</p>
                )}
                <div className="dialog-actions">
                  <button
                    className="primary-button"
                    type="submit"
                    disabled={!tabTask.trim()}
                  >
                    Подготовить запрос
                  </button>
                </div>
              </form>
            ) : (
              <>
                <label htmlFor="bridge-request">
                  1. Запрос для открытого чата Arena.ai
                </label>
                <textarea
                  id="bridge-request"
                  ref={tabRequestArea}
                  rows={4}
                  readOnly
                  value={tabDraft.request}
                  spellCheck={false}
                />
                <div className="bridge-actions">
                  <button className="primary-button" onClick={copyArenaTab}>
                    Скопировать запрос
                  </button>
                  <a
                    className="secondary-button"
                    href="https://arena.ai/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Открыть Arena.ai <ArrowUpRight size={13} />
                  </a>
                  <button
                    className="secondary-button"
                    onClick={() => {
                      setTabDraft(null);
                      setTabReply("");
                      setCopyStatus("");
                      setError("");
                    }}
                  >
                    Изменить задачу
                  </button>
                </div>
                <p className="muted" role="status">
                  {copyStatus ||
                    "Перейдите в уже открытую вкладку Arena.ai и вставьте запрос. Если вкладки нет, откройте её по кнопке выше."}
                </p>
                {tabDraft.attached.some((file) => file.truncated) && (
                  <p className="muted">
                    Файлы длиннее 12 000 символов приложены частично и не могут
                    быть изменены этим запросом.
                  </p>
                )}
                <form className="bridge-reply" onSubmit={reviewArenaTab}>
                  <label htmlFor="bridge-reply">2. Вставьте JSON-ответ</label>
                  <textarea
                    id="bridge-reply"
                    rows={4}
                    value={tabReply}
                    maxLength={tabReplyLimit}
                    placeholder="Скопируйте один JSON-блок целиком"
                    onChange={(e) => setTabReply(e.target.value)}
                    spellCheck={false}
                    required
                  />
                  <div className="dialog-actions">
                    <button
                      className="primary-button"
                      type="submit"
                      disabled={!tabReply.trim()}
                    >
                      Проверить ответ
                    </button>
                  </div>
                </form>
              </>
            )}
            {error && (
              <p className="dialog-error" role="alert">
                {error}
              </p>
            )}
          </section>
        </div>
      )}
      {modal === "arena" && (
        <div className="overlay" onClick={() => !connecting && setModal(null)}>
          <section
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="arena-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dialog-head">
              <span className="agent-symbol">
                <Link2 size={19} />
              </span>
              <h2 id="arena-title">Подключение модели</h2>
              <IconButton
                label="Закрыть"
                onClick={() => setModal(null)}
                disabled={connecting}
              >
                <X size={18} />
              </IconButton>
            </div>
            <div
              className="provider-options"
              role="group"
              aria-label="Источник модели"
            >
              <button
                className="secondary-button"
                aria-pressed={providerTab === "ollama_remote"}
                disabled={connecting}
                onClick={() => {
                  setProviderTab("ollama_remote");
                  setError("");
                }}
              >
                Ollama · на сервере
              </button>
              <button
                className="secondary-button"
                aria-pressed={providerTab === "ollama"}
                disabled={connecting}
                onClick={() => {
                  setProviderTab("ollama");
                  setError("");
                }}
              >
                Ollama · на ПК
              </button>
              <button
                className="secondary-button"
                aria-pressed={providerTab === "arena"}
                disabled={connecting}
                onClick={() => {
                  setProviderTab("arena");
                  setError("");
                }}
              >
                Arena.ai · с ключом
              </button>
            </div>
            {providerTab === "ollama_remote" ? (
              <>
                <p>
                  Укажите адрес уже настроенного сервера Ollama. Модель
                  запускается на сервере, устанавливать Ollama на ваш ПК не
                  нужно.
                </p>
                {model.provider === "ollama_remote" && (
                  <p className="active-remote">
                    Сейчас: <strong>{model.model}</strong> ·{" "}
                    {model.remoteOrigin}
                  </p>
                )}
                <label htmlFor="remote-origin">HTTPS-адрес сервера</label>
                <input
                  id="remote-origin"
                  type="url"
                  placeholder="https://models.example.com"
                  maxLength={2048}
                  value={remoteOrigin}
                  disabled={connecting}
                  onChange={(e) => {
                    setRemoteOrigin(e.target.value);
                    setRemoteOptions(null);
                    setRemoteChoice("");
                  }}
                />
                <label htmlFor="remote-token">
                  Токен доступа (если настроен)
                </label>
                <input
                  id="remote-token"
                  type="password"
                  autoComplete="off"
                  maxLength={512}
                  value={remoteToken}
                  disabled={connecting}
                  onChange={(e) => {
                    setRemoteToken(e.target.value);
                    setRemoteOptions(null);
                    setRemoteChoice("");
                  }}
                />
                <p className="muted">
                  Подключайтесь только к доверенному серверу: туда будут
                  отправляться запросы и прикреплённые файлы.
                </p>
                {remoteOptions?.length === 0 && (
                  <p role="status">
                    На сервере нет доступных моделей. Попросите администратора
                    установить модель.
                  </p>
                )}
                {remoteOptions?.length > 0 && (
                  <>
                    <label htmlFor="remote-model">Модель на сервере</label>
                    <select
                      id="remote-model"
                      value={remoteChoice}
                      disabled={connecting}
                      onChange={(e) => setRemoteChoice(e.target.value)}
                    >
                      {remoteOptions.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <div className="dialog-actions">
                  {model.provider === "ollama_remote" && (
                    <button
                      className="secondary-button"
                      disabled={connecting}
                      onClick={() => remoteAction("disconnect")}
                    >
                      Отключить
                    </button>
                  )}
                  <button
                    className="secondary-button"
                    disabled={connecting || !remoteOrigin.trim()}
                    onClick={() => remoteAction("list")}
                  >
                    Найти модели на сервере
                  </button>
                  <button
                    className="primary-button"
                    disabled={connecting || !remoteChoice}
                    onClick={() => remoteAction("connect")}
                  >
                    Подключить сервер
                  </button>
                </div>
                {connecting && <p role="status">Проверяем сервер…</p>}
              </>
            ) : providerTab === "ollama" ? (
              <>
                <p>
                  Установите и запустите{" "}
                  <a
                    href="https://ollama.com/download"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Ollama <ArrowUpRight size={12} />
                  </a>
                  . Скачайте модель ниже или выберите уже установленную.
                </p>
                <p className="muted">
                  Нет квоты на запросы. Интернет нужен только для скачивания.
                  Скорость и размер модели зависят от вашего компьютера.
                </p>
                {model.provider === "ollama" && (
                  <p>
                    Активная модель: <strong>{model.model}</strong>.
                  </p>
                )}
                <div
                  className="model-catalog"
                  aria-label="Каталог локальных моделей"
                >
                  {modelCatalog.map(({ id, label, size, note }) => (
                    <div className="catalog-row" key={id}>
                      <div>
                        <strong>{label}</strong>
                        <small>
                          {id} · {size} · {note}
                        </small>
                      </div>
                      <button
                        className="secondary-button"
                        aria-label={`Скачать ${id}`}
                        disabled={
                          connecting ||
                          ollamaModels?.includes(id) ||
                          model.model === id
                        }
                        onClick={() => pullModel(id)}
                      >
                        {ollamaModels?.includes(id) || model.model === id
                          ? "Установлена"
                          : downloadState?.id === id
                            ? "Загрузка…"
                            : "Скачать"}
                      </button>
                    </div>
                  ))}
                </div>
                {downloadState && (
                  <div className="download-progress">
                    <label htmlFor="model-progress">
                      {downloadState.percent === null
                        ? "Подготовка или проверка модели…"
                        : `Загрузка текущего блока: ${downloadState.percent}%`}
                    </label>
                    <progress
                      id="model-progress"
                      max="100"
                      value={downloadState.percent ?? undefined}
                    />
                    <button
                      className="secondary-button"
                      onClick={() => downloadAbort.current?.abort()}
                    >
                      Отменить загрузку
                    </button>
                  </div>
                )}
                {ollamaModels?.length === 0 && (
                  <p role="status">Локальных моделей пока нет.</p>
                )}
                {ollamaModels?.length > 0 && (
                  <>
                    <label htmlFor="ollama-model">Установленная модель</label>
                    <select
                      id="ollama-model"
                      disabled={connecting}
                      value={ollamaChoice}
                      onChange={(e) => setOllamaChoice(e.target.value)}
                    >
                      {ollamaModels.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </>
                )}
                <div className="dialog-actions">
                  {model.provider === "ollama" && (
                    <button
                      className="secondary-button"
                      disabled={connecting}
                      onClick={() => ollamaAction("disconnect")}
                    >
                      Отключить
                    </button>
                  )}
                  <button
                    className="secondary-button"
                    disabled={connecting}
                    onClick={() => ollamaAction("list")}
                  >
                    Найти модели
                  </button>
                  <button
                    className="primary-button"
                    disabled={
                      connecting ||
                      !ollamaChoice ||
                      (model.provider === "ollama" &&
                        model.model === ollamaChoice)
                    }
                    onClick={() => ollamaAction("connect")}
                  >
                    Подключить Ollama
                  </button>
                </div>
                {connecting && !downloadState && (
                  <p role="status">Проверяем Ollama…</p>
                )}
              </>
            ) : model.provider === "arena" ? (
              <>
                <p>
                  Arena API подключён. Модель: <strong>{model.model}</strong>.
                </p>
                <div className="dialog-actions">
                  <button
                    className="secondary-button"
                    onClick={(e) => configureArena(e, true)}
                    disabled={connecting}
                  >
                    Отключить
                  </button>
                  <button
                    className="primary-button"
                    onClick={() => setModal(null)}
                    disabled={connecting}
                  >
                    Готово
                  </button>
                </div>
              </>
            ) : (
              <form onSubmit={configureArena}>
                <p>
                  Создайте ключ на{" "}
                  <a
                    href="https://platform.arena.ai/dashboard/keys"
                    target="_blank"
                    rel="noreferrer"
                  >
                    портале Arena.ai <ArrowUpRight size={12} />
                  </a>
                  . Рабочая область должна разрешать запросы через API сторонних
                  приложений.
                </p>
                <label htmlFor="arena-key">Ключ Arena API</label>
                <input
                  id="arena-key"
                  name="key"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  autoFocus
                  maxLength={512}
                  required
                  disabled={connecting}
                />
                <p className="muted">
                  Ключ останется в памяти программы до закрытия. Arena.ai
                  получает текст запроса и содержимое прикреплённого файла.
                </p>
                <div className="dialog-actions">
                  <button
                    className="primary-button"
                    type="submit"
                    disabled={connecting}
                  >
                    <Link2 size={15} />{" "}
                    {connecting ? "Проверяем…" : "Подключить"}
                  </button>
                </div>
              </form>
            )}
            {error && (
              <p className="dialog-error" role="alert">
                {error}
              </p>
            )}
          </section>
        </div>
      )}
      {(modal === "commands" || modal === "context") && (
        <div className="overlay" onClick={() => setModal(null)}>
          <section
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="action-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dialog-head">
              <span className="agent-symbol">
                {modal === "context" ? (
                  <FileText size={18} />
                ) : (
                  <SquareTerminal size={18} />
                )}
              </span>
              <h2 id="action-title">
                {modal === "context" ? "Файлы контекста" : "Команды агента"}
              </h2>
              <IconButton label="Закрыть" onClick={() => setModal(null)}>
                <X size={18} />
              </IconButton>
            </div>
            {modal === "context" ? (
              <>
                <p>
                  Выберите до {maxExtraFiles} дополнительных файлов. Они будут
                  передаваться выбранной модели вместе с задачей.
                </p>
                <label htmlFor="context-query">Поиск файлов</label>
                <input
                  id="context-query"
                  autoFocus
                  value={contextQuery}
                  onChange={(e) => setContextQuery(e.target.value)}
                  placeholder="Например, server.ts"
                />
                <div className="context-list">
                  {paths
                    .filter(
                      (p) =>
                        shareable(p) &&
                        p
                          .toLowerCase()
                          .includes(contextQuery.trim().toLowerCase()),
                    )
                    .sort()
                    .map((p) => (
                      <label key={p}>
                        <input
                          type="checkbox"
                          checked={extraFiles.includes(p)}
                          disabled={
                            !extraFiles.includes(p) &&
                            extraFiles.length >= maxExtraFiles
                          }
                          onChange={(e) =>
                            setExtraFiles((list) =>
                              e.target.checked
                                ? [...list, p]
                                : list.filter((item) => item !== p),
                            )
                          }
                        />
                        <FileIcon path={p} />
                        <span>{p}</span>
                      </label>
                    ))}
                </div>
                <div className="dialog-actions">
                  <button
                    className="secondary-button"
                    onClick={() => setExtraFiles([])}
                    disabled={!extraFiles.length}
                  >
                    Очистить
                  </button>
                  <button
                    className="primary-button"
                    onClick={() => setModal(null)}
                  >
                    Готово · {extraFiles.length}
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>Введите / в поле чата, чтобы увидеть список команд.</p>
                {!model.desktop && (
                  <p className="muted">
                    Менеджер локальных моделей доступен в версии .exe.
                  </p>
                )}
                {commands
                  .filter(([command]) => command !== "/help")
                  .map(([command, description]) => (
                    <button
                      className="command-item"
                      disabled={command === "/model" && !model.desktop}
                      key={command}
                      onClick={() => {
                        setModal(null);
                        runCommand(command);
                      }}
                    >
                      <code>{command}</code>
                      <span>{description}</span>
                    </button>
                  ))}
              </>
            )}
          </section>
        </div>
      )}
      {modal &&
        !["arena", "arena-tab", "commands", "context"].includes(modal) && (
          <div className="overlay" onClick={() => setModal(null)}>
            <section
              className="dialog"
              role="dialog"
              aria-modal="true"
              aria-label={modal === "folder" ? "Открыть папку" : "Новый файл"}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="dialog-head">
                <span className="agent-symbol">
                  {modal === "folder" ? (
                    <FolderOpen size={19} />
                  ) : (
                    <FilePlus2 size={19} />
                  )}
                </span>
                <h2>{modal === "folder" ? "Открыть папку" : "Новый файл"}</h2>
                <IconButton label="Закрыть" onClick={() => setModal(null)}>
                  <X size={18} />
                </IconButton>
              </div>
              {modal === "folder" ? (
                <>
                  <p>
                    Выберите папку проекта. Arena Studio не получит доступ к
                    файлам за её пределами.
                  </p>
                  <div className="folder-options">
                    <button className="primary-button" onClick={pickFolder}>
                      <FolderOpen size={16} /> Выбрать папку с записью
                    </button>
                    <button
                      className="secondary-button"
                      onClick={() => importInput.current.click()}
                    >
                      <FolderPlus size={16} /> Импортировать копию
                    </button>
                  </div>
                  <p className="muted">
                    Импорт не меняет оригиналы. Изменённые файлы можно скачать
                    по одному.
                  </p>
                  {model.mode === "ai" && (
                    <p className="muted">
                      {model.provider === "ollama"
                        ? "Задачи и прикреплённые файлы получает локальная Ollama."
                        : "Отправленные задачи и прикреплённые файлы передаются поставщику модели."}
                    </p>
                  )}
                </>
              ) : (
                <form onSubmit={createFile}>
                  <p>Укажите путь относительно открытой рабочей папки.</p>
                  <label htmlFor="new-path">Путь файла</label>
                  <input
                    id="new-path"
                    autoFocus
                    placeholder="src/utils.ts"
                    value={newPath}
                    onChange={(e) => setNewPath(e.target.value)}
                  />
                  <div className="dialog-actions">
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => setModal(null)}
                    >
                      Отмена
                    </button>
                    <button className="primary-button" type="submit">
                      <Plus size={16} /> Создать
                    </button>
                  </div>
                </form>
              )}
              {error && (
                <p className="dialog-error" role="alert">
                  {error}
                </p>
              )}
            </section>
          </div>
        )}
      <input
        hidden
        type="file"
        webkitdirectory=""
        multiple
        ref={importInput}
        onChange={importFolder}
      />
      {review && (
        <div className="overlay" onClick={() => setReview(null)}>
          <section
            className="dialog diff-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Правка агента"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="dialog-head">
              <span className="agent-symbol">
                <Code2 size={18} />
              </span>
              <h2>Правка агента</h2>
              <IconButton label="Закрыть" onClick={() => setReview(null)}>
                <X size={18} />
              </IconButton>
            </div>
            <p>
              {review.path} ·{" "}
              {review.before === undefined ? "новый файл" : "изменение файла"}
            </p>
            <div className="diff" key={diffPage}>
              {diff
                .slice(diffPage * pageSize, (diffPage + 1) * pageSize)
                .map(([sign, line], i) => (
                  <div
                    key={i}
                    className={
                      sign === "+" ? "added" : sign === "−" ? "removed" : ""
                    }
                  >
                    {sign} {line}
                  </div>
                ))}
            </div>
            {diff.length > pageSize && (
              <div className="diff-pages">
                <button
                  className="secondary-button"
                  disabled={!diffPage}
                  onClick={() => setDiffPage((p) => p - 1)}
                >
                  Назад
                </button>
                <span>
                  {diffPage + 1} / {Math.ceil(diff.length / pageSize)}
                </span>
                <button
                  className="secondary-button"
                  disabled={(diffPage + 1) * pageSize >= diff.length}
                  onClick={() => setDiffPage((p) => p + 1)}
                >
                  Далее
                </button>
              </div>
            )}
            {review.error && (
              <p className="dialog-error" role="alert">
                {review.error}
              </p>
            )}
            <div className="dialog-actions">
              <button
                className="secondary-button"
                onClick={() => setReview(null)}
              >
                Закрыть
              </button>
              <button className="primary-button" onClick={apply}>
                <Check size={16} /> Принять в редактор
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
