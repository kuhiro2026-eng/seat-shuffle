import { useEffect, useMemo, useState, type ClipboardEvent } from "react";

type ScreenStep =
  | "welcome"
  | "dinner-setup"
  | "dinner-names"
  | "dinner-result"
  | "school-roster"
  | "school-layout"
  | "school-result";

type SchoolMode = "random" | "manual";
type OverflowMode = "last-table" | "distribute-evenly";
type FrontAnchor = "top-blackboard" | "bottom-teacher-desk";

interface TableAssignment {
  tableNumber: number;
  capacity: number;
  members: string[];
}

interface StudentEntry {
  id: string;
  number: string;
  name: string;
  furigana: string;
}

interface SeatCell {
  id: string;
  row: number;
  col: number;
  enabled: boolean;
  student: StudentEntry | null;
}

interface EditingTarget {
  row: number;
  col: number;
}

interface PersistedAppState {
  tableCount: number;
  capacities: number[];
  overflowMode: OverflowMode;
  rawDinnerNames: string;
  rosterRows: StudentEntry[];
  schoolMode: SchoolMode;
  frontAnchor: FrontAnchor;
  seatGrid: SeatCell[][];
}

const STORAGE_KEY = "seat_shuffle_maker_state_v1";

const TABLE_ACCENTS = [
  { bg: "#eef2ff", border: "#6366f1", badgeBg: "#4338ca", text: "#1e1b4b" },
  { bg: "#ecfdf5", border: "#10b981", badgeBg: "#047857", text: "#064e3b" },
  { bg: "#fffbeb", border: "#f59e0b", badgeBg: "#b45309", text: "#451a03" },
  { bg: "#fdf2f8", border: "#ec4899", badgeBg: "#be185d", text: "#500724" },
  { bg: "#f0f9ff", border: "#0ea5e9", badgeBg: "#0369a1", text: "#0c4a6e" },
  { bg: "#f5f3ff", border: "#8b5cf6", badgeBg: "#6d28d9", text: "#2e1065" },
];

const INITIAL_ROSTER_ROWS: StudentEntry[] = [
  { id: "st-1", number: "1", name: "佐藤 太郎", furigana: "さとう たろう" },
  { id: "st-2", number: "2", name: "鈴木 花子", furigana: "すずき はなこ" },
  { id: "st-3", number: "3", name: "高橋 健太", furigana: "たかはし けんた" },
  { id: "st-4", number: "4", name: "田中 美咲", furigana: "たなか みさき" },
  { id: "st-5", number: "5", name: "伊藤 翔", furigana: "いとう しょう" },
  { id: "st-6", number: "6", name: "渡辺 結衣", furigana: "わたなべ ゆい" },
  { id: "st-7", number: "7", name: "山本 陸", furigana: "やまもと りく" },
  { id: "st-8", number: "8", name: "中村 陽菜", furigana: "なかむら ひな" },
  { id: "st-9", number: "9", name: "小林 大樹", furigana: "こばやし だいき" },
  { id: "st-10", number: "10", name: "加藤 彩花", furigana: "かとう あやか" },
  { id: "st-11", number: "11", name: "吉田 蓮", furigana: "よしだ れん" },
  { id: "st-12", number: "12", name: "山田 桜", furigana: "やまだ さくら" },
];

const DEFAULT_DINNER_NAMES =
  "佐藤\n鈴木\n高橋\n田中\n伊藤\n渡辺\n山本\n中村\n小林\n加藤\n吉田\n山田";

function createEmptyStudentRow(indexNumber: number): StudentEntry {
  return {
    id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    number: String(indexNumber),
    name: "",
    furigana: "",
  };
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, "").trim().toLowerCase();
}

function getDisplayLength(value: string): number {
  let score = 0;
  for (const ch of value) {
    if (/[\u0020-\u007E]/.test(ch)) {
      score += 0.65;
    } else {
      score += 1.05;
    }
  }
  return score;
}

function shuffleArray<T>(items: T[]): T[] {
  const copied = [...items];
  for (let i = copied.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copied[i], copied[j]] = [copied[j], copied[i]];
  }
  return copied;
}

function parseDinnerNames(raw: string): string[] {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

function createInitialGrid(rows: number, cols: number): SeatCell[][] {
  return Array.from({ length: rows }, (_, r) =>
    Array.from({ length: cols }, (_, c) => ({
      id: `r${r}-c${c}-${Math.random().toString(36).slice(2, 7)}`,
      row: r,
      col: c,
      enabled: true,
      student: null,
    }))
  );
}

function loadSavedState(): Partial<PersistedAppState> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return typeof parsed === "object" && parsed !== null ? parsed : {};
  } catch {
    return {};
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function escapeCsvField(value: string): string {
  const escaped = value.replace(/"/g, '""');
  return `"${escaped}"`;
}

function downloadCsvFile(filename: string, rows: string[][]): void {
  const csvContent =
    "\uFEFF" + rows.map((row) => row.map(escapeCsvField).join(",")).join("\r\n");
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export default function App() {
  const saved = useMemo(() => loadSavedState(), []);

  const [step, setStep] = useState<ScreenStep>("welcome");
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [saveNotice, setSaveNotice] = useState<string>("");

  // --- 食事会モード用 ---
  const [tableCount, setTableCount] = useState<number>(
    typeof saved.tableCount === "number" ? saved.tableCount : 3
  );
  const [capacities, setCapacities] = useState<number[]>(
    Array.isArray(saved.capacities) && saved.capacities.length > 0
      ? saved.capacities
      : [4, 4, 4]
  );
  const [overflowMode, setOverflowMode] = useState<OverflowMode>(
    saved.overflowMode === "distribute-evenly"
      ? "distribute-evenly"
      : "last-table"
  );
  const [rawDinnerNames, setRawDinnerNames] = useState<string>(
    typeof saved.rawDinnerNames === "string"
      ? saved.rawDinnerNames
      : DEFAULT_DINNER_NAMES
  );
  const [dinnerTables, setDinnerTables] = useState<TableAssignment[]>([]);
  const [dinnerOverflowCount, setDinnerOverflowCount] = useState<number>(0);

  // --- 学校モード用（表形式名簿） ---
  const [rosterRows, setRosterRows] = useState<StudentEntry[]>(
    Array.isArray(saved.rosterRows) && saved.rosterRows.length > 0
      ? saved.rosterRows
      : INITIAL_ROSTER_ROWS
  );
  const [schoolMode, setSchoolMode] = useState<SchoolMode>(
    saved.schoolMode === "manual" ? "manual" : "random"
  );
  const [frontAnchor, setFrontAnchor] = useState<FrontAnchor>(
    saved.frontAnchor === "bottom-teacher-desk"
      ? "bottom-teacher-desk"
      : "top-blackboard"
  );
  const [seatGrid, setSeatGrid] = useState<SeatCell[][]>(
    Array.isArray(saved.seatGrid) && saved.seatGrid.length > 0
      ? saved.seatGrid
      : createInitialGrid(6, 6)
  );
  const [assignedResultGrid, setAssignedResultGrid] = useState<SeatCell[][]>([]);
  const [editingTarget, setEditingTarget] = useState<EditingTarget | null>(null);
  const [swapSource, setSwapSource] = useState<EditingTarget | null>(null);
  const [isSwapMode, setIsSwapMode] = useState<boolean>(false);
  const [manualQuery, setManualQuery] = useState<string>("");
  const [manualFeedback, setManualFeedback] = useState<string>("");

  // ブラウザ（localStorage）への自動保存
  useEffect(() => {
    try {
      const payload: PersistedAppState = {
        tableCount,
        capacities,
        overflowMode,
        rawDinnerNames,
        rosterRows,
        schoolMode,
        frontAnchor,
        seatGrid,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ストレージ容量超過やプライベートブラウズ制限時は無視
    }
  }, [
    tableCount,
    capacities,
    overflowMode,
    rawDinnerNames,
    rosterRows,
    schoolMode,
    frontAnchor,
    seatGrid,
  ]);

  const handleResetSavedData = () => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // 無視
    }
    setTableCount(3);
    setCapacities([4, 4, 4]);
    setOverflowMode("last-table");
    setRawDinnerNames(DEFAULT_DINNER_NAMES);
    setRosterRows(INITIAL_ROSTER_ROWS);
    setSchoolMode("random");
    setFrontAnchor("top-blackboard");
    setSeatGrid(createInitialGrid(6, 6));
    setAssignedResultGrid([]);
    setEditingTarget(null);
    setSwapSource(null);
    setIsSwapMode(false);
    setManualFeedback("");
    setErrorMessage("");
    setSaveNotice("保存データを初期状態に戻しました。");
  };

  const dinnerTotalCapacity = capacities.reduce((sum, cap) => sum + cap, 0);
  const parsedDinnerNames = parseDinnerNames(rawDinnerNames);

  const activeStudents = useMemo(() => {
    return rosterRows
      .filter((row) => row.name.trim().length > 0)
      .map((row, idx) => ({
        id: row.id,
        number: row.number.trim() || String(idx + 1),
        name: row.name.trim(),
        furigana: row.furigana.trim(),
      }));
  }, [rosterRows]);

  const filteredCandidates = useMemo(() => {
    const q = normalizeText(manualQuery);
    if (!q) return activeStudents.slice(0, 8);
    return activeStudents
      .filter(
        (st) =>
          normalizeText(st.number).includes(q) ||
          normalizeText(st.name).includes(q) ||
          (st.furigana && normalizeText(st.furigana).includes(q))
      )
      .slice(0, 8);
  }, [manualQuery, activeStudents]);

  const seatMinWidthPx = useMemo(() => {
    let maxScore = 5;

    const checkEntry = (st: StudentEntry | null | undefined) => {
      if (!st) return;
      const nameScore = getDisplayLength(st.name);
      const kanaScore = getDisplayLength(st.furigana) * 0.7;
      const numScore = getDisplayLength(st.number) * 0.75;
      maxScore = Math.max(maxScore, nameScore, kanaScore, numScore);
    };

    activeStudents.forEach(checkEntry);
    assignedResultGrid.forEach((row) =>
      row.forEach((cell) => checkEntry(cell.student))
    );

    const computed = Math.round(72 + maxScore * 17);
    return Math.max(135, Math.min(340, computed));
  }, [activeStudents, assignedResultGrid]);

  const seatMinHeightPx = useMemo(() => {
    const longestNameLen = Math.max(
      0,
      ...activeStudents.map((s) => s.name.length),
      ...assignedResultGrid.flatMap((r) =>
        r.map((c) => c.student?.name.length ?? 0)
      )
    );
    return longestNameLen >= 10 ? 78 : 66;
  }, [activeStudents, assignedResultGrid]);

  const enabledSeatCount = useMemo(() => {
    return seatGrid.reduce(
      (sum, row) => sum + row.filter((cell) => cell.enabled).length,
      0
    );
  }, [seatGrid]);

  const colCount = seatGrid[0]?.length ?? 6;
  const rowCount = seatGrid.length;
  const resultColCount = assignedResultGrid[0]?.length ?? colCount;

  const displayResultRows = useMemo(() => {
    const indexed = assignedResultGrid.map((row, actualRowIdx) => ({
      row,
      actualRowIdx,
    }));
    return frontAnchor === "bottom-teacher-desk"
      ? [...indexed].reverse()
      : indexed;
  }, [assignedResultGrid, frontAnchor]);

  // --- 名簿テーブル操作＆1列/複数列ペースト ---
  const handleRosterFieldChange = (
    rowIndex: number,
    field: "number" | "name" | "furigana",
    value: string
  ) => {
    setRosterRows((prev) =>
      prev.map((row, idx) =>
        idx === rowIndex ? { ...row, [field]: value } : row
      )
    );
  };

  const handleAddRosterRow = () => {
    setRosterRows((prev) => [
      ...prev,
      createEmptyStudentRow(prev.length + 1),
    ]);
  };

  const handleRemoveRosterRow = (rowIndex: number) => {
    setRosterRows((prev) => {
      if (prev.length <= 1) {
        return [createEmptyStudentRow(1)];
      }
      return prev.filter((_, idx) => idx !== rowIndex);
    });
  };

  const handleClearRosterRows = () => {
    setRosterRows(
      Array.from({ length: 6 }, (_, idx) => createEmptyStudentRow(idx + 1))
    );
  };

  const handleRosterPaste = (
    e: ClipboardEvent<HTMLInputElement>,
    startRowIdx: number,
    startColIdx: 0 | 1 | 2
  ) => {
    const text = e.clipboardData.getData("text/plain");
    if (!text) return;

    const lines = text.split(/\r?\n/).map((line) => line.replace(/\r$/, ""));
    if (lines.length > 1 && lines[lines.length - 1].trim() === "") {
      lines.pop();
    }
    if (lines.length === 0) return;

    const hasAnyTab = lines.some((line) => line.includes("\t"));
    const parsedMatrix = lines.map((line) =>
      hasAnyTab
        ? line.split("\t").map((c) => c.trim())
        : [line.trim()]
    );

    const isMultiRowOrMultiCol =
      parsedMatrix.length > 1 ||
      parsedMatrix.some((cols) => cols.length > 1);

    if (!isMultiRowOrMultiCol) return;

    e.preventDefault();

    setRosterRows((prev) => {
      const next = prev.map((r) => ({ ...r }));
      const neededRows = startRowIdx + parsedMatrix.length;
      while (next.length < neededRows) {
        next.push(createEmptyStudentRow(next.length + 1));
      }

      parsedMatrix.forEach((cols, rOffset) => {
        const targetRowIdx = startRowIdx + rOffset;
        const currentRow = next[targetRowIdx];

        if (cols.length === 1) {
          // 1列ずつコピーした縦リストを、選択中の列にそのまま流し込む
          const val = cols[0] ?? "";
          if (startColIdx === 0) currentRow.number = val;
          else if (startColIdx === 1) currentRow.name = val;
          else currentRow.furigana = val;
        } else if (cols.length >= 3 && startColIdx === 0) {
          currentRow.number = cols[0] || String(targetRowIdx + 1);
          currentRow.name = cols[1] || "";
          currentRow.furigana = cols.slice(2).join(" ").trim();
        } else {
          cols.forEach((val, cOffset) => {
            const colPos = startColIdx + cOffset;
            if (colPos === 0) currentRow.number = val;
            else if (colPos === 1) currentRow.name = val;
            else if (colPos === 2) currentRow.furigana = val;
          });
        }
      });

      return next;
    });
  };

  const handleDownloadPdf = () => {
    window.print();
  };

  // --- 食事会ハンドラ ---
  const handleTableCountChange = (nextCount: number) => {
    const clamped = Math.max(
      1,
      Math.min(20, Number.isNaN(nextCount) ? 1 : nextCount)
    );
    setTableCount(clamped);
    setCapacities((prev) => {
      if (prev.length === clamped) return prev;
      if (prev.length > clamped) return prev.slice(0, clamped);
      return [...prev, ...Array(clamped - prev.length).fill(4)];
    });
  };

  const handleCapacityChange = (index: number, value: number) => {
    const safeCap = Math.max(1, Math.min(30, Number.isNaN(value) ? 1 : value));
    setCapacities((prev) =>
      prev.map((cap, idx) => (idx === index ? safeCap : cap))
    );
  };

  const assignDinnerWithNames = (namesSource: string[]) => {
    const shuffled = shuffleArray(namesSource);
    let cursor = 0;
    const assigned: TableAssignment[] = capacities.map((cap, index) => {
      const members = shuffled.slice(cursor, cursor + cap);
      cursor += cap;
      return {
        tableNumber: index + 1,
        capacity: cap,
        members,
      };
    });

    const overflowNames = shuffled.slice(cursor);
    setDinnerOverflowCount(overflowNames.length);

    if (overflowNames.length > 0 && assigned.length > 0) {
      if (overflowMode === "distribute-evenly") {
        overflowNames.forEach((person, idx) => {
          assigned[idx % assigned.length].members.push(person);
        });
      } else {
        assigned[assigned.length - 1].members.push(...overflowNames);
      }
    }

    setDinnerTables(assigned);
  };

  const handleAssignDinnerSeats = () => {
    setErrorMessage("");
    if (parsedDinnerNames.length === 0) {
      setErrorMessage("名前を1人以上入力してください。");
      return;
    }

    assignDinnerWithNames(parsedDinnerNames);
    setStep("dinner-result");
  };

  const handleReassignDinnerSeatNumbers = () => {
    setDinnerTables((prev) =>
      prev.map((table) => ({
        ...table,
        members: shuffleArray(table.members),
      }))
    );
  };

  const handleExportDinnerCsv = () => {
    const rows: string[][] = [["テーブル番号", "席番号", "参加者名"]];
    dinnerTables.forEach((table) => {
      table.members.forEach((person, idx) => {
        rows.push([
          `テーブル ${table.tableNumber}`,
          `席 ${idx + 1}`,
          person,
        ]);
      });
    });
    downloadCsvFile("食事会_席替え結果.csv", rows);
  };

  const handleExportDinnerPng = () => {
    if (dinnerTables.length === 0) return;
    const cols = Math.min(3, Math.max(1, dinnerTables.length));
    const rowsCount = Math.ceil(dinnerTables.length / cols);
    const cardW = 320;
    const gap = 20;
    const pad = 28;

    const maxMembers = Math.max(1, ...dinnerTables.map((t) => t.members.length));
    const cardH = 74 + maxMembers * 42;

    const canvas = document.createElement("canvas");
    canvas.width = pad * 2 + cols * cardW + (cols - 1) * gap;
    canvas.height = pad * 2 + 52 + rowsCount * cardH + (rowsCount - 1) * gap;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.fillStyle = "#0f172a";
    ctx.font = 'bold 22px "Hiragino Sans", "Meiryo", sans-serif';
    ctx.fillText("食事会 席替え結果", pad, pad + 26);

    dinnerTables.forEach((table, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      const x = pad + c * (cardW + gap);
      const y = pad + 52 + r * (cardH + gap);
      const accent = TABLE_ACCENTS[idx % TABLE_ACCENTS.length];

      ctx.fillStyle = accent.bg;
      ctx.strokeStyle = accent.border;
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, x, y, cardW, cardH, 14);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = accent.badgeBg;
      drawRoundedRect(ctx, x + 14, y + 14, 128, 30, 15);
      ctx.fill();

      ctx.fillStyle = "#ffffff";
      ctx.font = 'bold 14px "Hiragino Sans", "Meiryo", sans-serif';
      ctx.fillText(`テーブル ${table.tableNumber}`, x + 26, y + 34);

      table.members.forEach((member, mIdx) => {
        const my = y + 58 + mIdx * 42;
        ctx.fillStyle = "#ffffff";
        ctx.strokeStyle = "rgba(15,23,42,0.14)";
        ctx.lineWidth = 1;
        drawRoundedRect(ctx, x + 14, my, cardW - 28, 34, 8);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = accent.text;
        ctx.font = 'bold 12px "Hiragino Sans", "Meiryo", sans-serif';
        ctx.fillText(`席 ${mIdx + 1}`, x + 24, my + 22);

        ctx.fillStyle = "#0f172a";
        ctx.font = 'bold 15px "Hiragino Sans", "Meiryo", sans-serif';
        ctx.fillText(member, x + 76, my + 22);
      });
    });

    const link = document.createElement("a");
    link.download = "食事会_席替え結果.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  // --- 学校陣形ハンドラ ---
  const handleAddColumn = () => {
    setSeatGrid((prev) =>
      prev.map((row, rIdx) => {
        const currentCols = row.length;
        const insertIndex = Math.floor(currentCols / 2);
        const newCell: SeatCell = {
          id: `r${rIdx}-c${currentCols}-${Math.random().toString(36).slice(2, 7)}`,
          row: rIdx,
          col: insertIndex,
          enabled: true,
          student: null,
        };
        const nextRow = [...row];
        nextRow.splice(insertIndex, 0, newCell);
        return nextRow.map((cell, cIdx) => ({ ...cell, col: cIdx }));
      })
    );
  };

  const handleRemoveColumn = () => {
    setSeatGrid((prev) => {
      const currentCols = prev[0]?.length ?? 6;
      if (currentCols <= 2) return prev;
      const removeIndex = Math.floor((currentCols - 1) / 2);
      return prev.map((row) => {
        const nextRow = row.filter((_, cIdx) => cIdx !== removeIndex);
        return nextRow.map((cell, cIdx) => ({ ...cell, col: cIdx }));
      });
    });
  };

  const handleAddRow = () => {
    setSeatGrid((prev) => {
      const cols = prev[0]?.length ?? 6;
      const nextRowIndex = prev.length;
      const newRow: SeatCell[] = Array.from({ length: cols }, (_, cIdx) => ({
        id: `r${nextRowIndex}-c${cIdx}-${Math.random().toString(36).slice(2, 7)}`,
        row: nextRowIndex,
        col: cIdx,
        enabled: true,
        student: null,
      }));
      return [...prev, newRow];
    });
  };

  const handleRemoveRow = () => {
    setSeatGrid((prev) => {
      if (prev.length <= 1) return prev;
      return prev.slice(0, prev.length - 1);
    });
  };

  const handleToggleSeat = (rowIndex: number, colIndex: number) => {
    setSeatGrid((prev) =>
      prev.map((row, rIdx) =>
        rIdx !== rowIndex
          ? row
          : row.map((cell, cIdx) =>
            cIdx !== colIndex
              ? cell
              : { ...cell, enabled: !cell.enabled, student: null }
          )
      )
    );
  };

  const runRandomSchoolShuffle = () => {
    if (activeStudents.length !== enabledSeatCount) {
      return;
    }
    const shuffledStudents = shuffleArray(activeStudents);
    let idx = 0;

    const nextResultGrid: SeatCell[][] = seatGrid.map((row) =>
      row.map((cell) => {
        if (!cell.enabled) {
          return { ...cell, student: null };
        }
        const assignedStudent = shuffledStudents[idx] ?? null;
        idx += 1;
        return { ...cell, student: assignedStudent };
      })
    );

    setEditingTarget(null);
    setSwapSource(null);
    setIsSwapMode(false);
    setManualQuery("");
    setManualFeedback("");
    setAssignedResultGrid(nextResultGrid);
    setStep("school-result");
  };

  const openManualBlankGrid = () => {
    const blankResultGrid: SeatCell[][] = seatGrid.map((row) =>
      row.map((cell) => ({
        ...cell,
        student: null,
      }))
    );

    setEditingTarget(null);
    setSwapSource(null);
    setIsSwapMode(false);
    setManualQuery("");
    setManualFeedback("");
    setAssignedResultGrid(blankResultGrid);
    setStep("school-result");
  };

  const handleStartSchoolSeat = () => {
    if (schoolMode === "manual") {
      openManualBlankGrid();
      return;
    }
    if (activeStudents.length !== enabledSeatCount) {
      return;
    }
    runRandomSchoolShuffle();
  };

  const resolveStudentFromInput = (input: string): StudentEntry | null => {
    const trimmed = input.trim();
    if (!trimmed) return null;

    const normalized = normalizeText(trimmed);

    const byNumber = activeStudents.find(
      (st) => normalizeText(st.number) === normalized
    );
    if (byNumber) return byNumber;

    const byNameOrFurigana = activeStudents.find(
      (st) =>
        normalizeText(st.name) === normalized ||
        (st.furigana && normalizeText(st.furigana) === normalized)
    );
    if (byNameOrFurigana) return byNameOrFurigana;

    if (/^[0-9０-９\-ー]+$/.test(trimmed)) {
      return {
        id: `custom-${Date.now()}`,
        number: trimmed,
        name: "（未登録）",
        furigana: "",
      };
    }

    return {
      id: `custom-${Date.now()}`,
      number: "-",
      name: trimmed,
      furigana: "",
    };
  };

  const swapTwoSeats = (first: EditingTarget, second: EditingTarget) => {
    if (first.row === second.row && first.col === second.col) return;
    setAssignedResultGrid((prev) => {
      const cellA = prev[first.row]?.[first.col];
      const cellB = prev[second.row]?.[second.col];
      if (!cellA?.enabled || !cellB?.enabled) return prev;

      const studentA = cellA.student;
      const studentB = cellB.student;

      return prev.map((row, rIdx) =>
        row.map((cell, cIdx) => {
          if (rIdx === first.row && cIdx === first.col) {
            return { ...cell, student: studentB };
          }
          if (rIdx === second.row && cIdx === second.col) {
            return { ...cell, student: studentA };
          }
          return cell;
        })
      );
    });
    setManualFeedback(
      `${first.row + 1}行${first.col + 1}列と ${second.row + 1}行${second.col + 1}列の席を入れ替えました。`
    );
  };

  const handleManualSeatClick = (rIdx: number, cIdx: number) => {
    if (schoolMode !== "manual") return;
    const targetCell = assignedResultGrid[rIdx]?.[cIdx];
    if (!targetCell || !targetCell.enabled) return;

    if (isSwapMode) {
      if (!swapSource) {
        setSwapSource({ row: rIdx, col: cIdx });
        setManualFeedback(
          `${rIdx + 1}行・${cIdx + 1}列を選択しました。入れ替え先の席をクリックしてください。`
        );
        return;
      }
      if (swapSource.row === rIdx && swapSource.col === cIdx) {
        setSwapSource(null);
        setManualFeedback("入れ替え元の選択を解除しました。");
        return;
      }
      swapTwoSeats(swapSource, { row: rIdx, col: cIdx });
      setSwapSource(null);
      return;
    }

    if (
      editingTarget &&
      (editingTarget.row !== rIdx || editingTarget.col !== cIdx) &&
      targetCell.student
    ) {
      swapTwoSeats(editingTarget, { row: rIdx, col: cIdx });
      setEditingTarget(null);
      setManualQuery("");
      return;
    }

    setEditingTarget({ row: rIdx, col: cIdx });
    setManualQuery(
      targetCell.student
        ? targetCell.student.name || targetCell.student.number
        : ""
    );
    setManualFeedback("");
  };

  const handleManualSeatDoubleClick = (rIdx: number, cIdx: number) => {
    if (schoolMode !== "manual") return;
    const targetCell = assignedResultGrid[rIdx]?.[cIdx];
    if (!targetCell || !targetCell.enabled) return;

    setAssignedResultGrid((prev) =>
      prev.map((row, rowIndex) =>
        rowIndex !== rIdx
          ? row
          : row.map((cell, colIndex) =>
            colIndex !== cIdx ? cell : { ...cell, student: null }
          )
      )
    );
    setSwapSource(null);
    setIsSwapMode(false);
    setEditingTarget({ row: rIdx, col: cIdx });
    setManualQuery("");
    setManualFeedback(
      `${rIdx + 1}行・${cIdx + 1}列の席をリセットしました。新しい情報を入力してください。`
    );
  };

  const applyStudentToEditingSeat = (matched: StudentEntry) => {
    if (!editingTarget) return;
    const { row: targetRow, col: targetCol } = editingTarget;

    setAssignedResultGrid((prev) =>
      prev.map((row, rIdx) =>
        row.map((cell, cIdx) => {
          if (!cell.enabled) return cell;

          const isSameStudent =
            cell.student &&
            cell.student.name === matched.name &&
            cell.student.number === matched.number &&
            cell.student.furigana === matched.furigana;

          if (rIdx === targetRow && cIdx === targetCol) {
            return { ...cell, student: matched };
          }
          if (isSameStudent) {
            return { ...cell, student: null };
          }
          return cell;
        })
      )
    );

    setEditingTarget(null);
    setManualQuery("");
    setManualFeedback(
      `${targetRow + 1}行・${targetCol + 1}列に「${matched.name}」さんを配置しました。`
    );
  };

  const handleSaveManualSeat = () => {
    if (!editingTarget) return;
    const matched = resolveStudentFromInput(manualQuery);
    if (!matched) {
      setManualFeedback("出席番号・名前・ふりがなのいずれかを入力してください。");
      return;
    }
    applyStudentToEditingSeat(matched);
  };

  const handleExportSchoolCsv = () => {
    const rows: string[][] = [
      ["表示行", "列", "状態", "出席番号", "名前", "ふりがな"],
    ];
    displayResultRows.forEach(({ row }, visualRowIdx) => {
      row.forEach((cell, colIdx) => {
        if (!cell.enabled) {
          rows.push([
            String(visualRowIdx + 1),
            String(colIdx + 1),
            "空席（OFF）",
            "",
            "",
            "",
          ]);
        } else if (cell.student) {
          rows.push([
            String(visualRowIdx + 1),
            String(colIdx + 1),
            "配置済み",
            cell.student.number,
            cell.student.name,
            cell.student.furigana,
          ]);
        } else {
          rows.push([
            String(visualRowIdx + 1),
            String(colIdx + 1),
            "未配置",
            "",
            "",
            "",
          ]);
        }
      });
    });
    downloadCsvFile("学校_座席表.csv", rows);
  };

  const handleExportSchoolPng = () => {
    if (displayResultRows.length === 0) return;
    const cols = resultColCount;
    const rowsCount = displayResultRows.length;
    const cellW = Math.max(150, seatMinWidthPx);
    const cellH = Math.max(66, seatMinHeightPx);
    const gap = 12;
    const pad = 28;
    const boardH = 44;

    const canvas = document.createElement("canvas");
    canvas.width = pad * 2 + cols * cellW + (cols - 1) * gap;
    canvas.height = pad * 2 + boardH + 22 + rowsCount * cellH + (rowsCount - 1) * gap;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const anchorLabel =
      frontAnchor === "top-blackboard" ? "黒 板" : "教 卓";
    const boardY =
      frontAnchor === "top-blackboard"
        ? pad
        : canvas.height - pad - boardH;
    const gridStartY =
      frontAnchor === "top-blackboard" ? pad + boardH + 22 : pad;

    ctx.fillStyle = "#14532d";
    ctx.strokeStyle = "#92400e";
    ctx.lineWidth = 4;
    drawRoundedRect(ctx, pad, boardY, canvas.width - pad * 2, boardH, 10);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#f8fafc";
    ctx.font = 'bold 18px "Hiragino Sans", "Meiryo", sans-serif';
    ctx.textAlign = "center";
    ctx.fillText(anchorLabel, canvas.width / 2, boardY + 28);
    ctx.textAlign = "left";

    displayResultRows.forEach(({ row }, rIdx) => {
      row.forEach((cell, cIdx) => {
        if (!cell.enabled) return;
        const x = pad + cIdx * (cellW + gap);
        const y = gridStartY + rIdx * (cellH + gap);
        const st = cell.student;

        ctx.fillStyle = st ? "#ffffff" : "#f1f5f9";
        ctx.strokeStyle = st ? "#6366f1" : "#94a3b8";
        ctx.lineWidth = 2;
        drawRoundedRect(ctx, x, y, cellW, cellH, 10);
        ctx.fill();
        ctx.stroke();

        if (st) {
          ctx.fillStyle = "#eef2ff";
          drawRoundedRect(ctx, x + 10, y + 14, 34, 24, 6);
          ctx.fill();

          ctx.fillStyle = "#4338ca";
          ctx.font = 'bold 12px "Hiragino Sans", "Meiryo", sans-serif';
          ctx.fillText(st.number, x + 16, y + 30);

          ctx.fillStyle = "#64748b";
          ctx.font = '10px "Hiragino Sans", "Meiryo", sans-serif';
          ctx.fillText(st.furigana || "", x + 52, y + 23);

          ctx.fillStyle = "#0f172a";
          ctx.font = 'bold 15px "Hiragino Sans", "Meiryo", sans-serif';
          ctx.fillText(st.name, x + 52, y + 43);
        }
      });
    });

    const link = document.createElement("a");
    link.download = "学校_座席表.png";
    link.href = canvas.toDataURL("image/png");
    link.click();
  };

  const isSchoolCountMatched =
    activeStudents.length > 0 && activeStudents.length === enabledSeatCount;

  const frontBanner = (
    <div
      style={{
        backgroundColor: "#14532d",
        border: "4px solid #92400e",
        borderRadius: 10,
        color: "#f8fafc",
        textAlign: "center",
        fontWeight: 800,
        fontSize: 18,
        letterSpacing: "0.25em",
        padding: "10px 16px",
      }}
    >
      {frontAnchor === "top-blackboard" ? "黒 板" : "教 卓"}
    </div>
  );

  return (
    <div
      className="seat-app-outer"
      style={{
        minHeight: "100vh",
        background:
          "linear-gradient(160deg, #eff6ff 0%, #fefce8 55%, #f0fdf4 100%)",
        color: "#0f172a",
        padding: "28px 16px",
        fontFamily:
          '"Hiragino Sans", "Meiryo", system-ui, -apple-system, sans-serif',
      }}
    >
      <style>{`
        @media print {
          .no-print {
            display: none !important;
          }
          .seat-app-outer {
            background: #ffffff !important;
            padding: 0 !important;
            min-height: auto !important;
          }
          .seat-app-card {
            box-shadow: none !important;
            border: none !important;
            max-width: 100% !important;
            padding: 12px !important;
          }
        }
      `}</style>

      <div
        className="seat-app-card"
        style={{
          maxWidth: 1080,
          margin: "0 auto",
          backgroundColor: "#ffffff",
          borderRadius: 20,
          boxShadow: "0 12px 32px rgba(15, 23, 42, 0.08)",
          border: "1px solid #e2e8f0",
          padding: "28px 24px",
        }}
      >
        <header
          className="no-print"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
            paddingBottom: 16,
            marginBottom: 24,
            borderBottom: "2px solid #f1f5f9",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <span
              style={{
                backgroundColor: "#4338ca",
                color: "#ffffff",
                fontWeight: 700,
                fontSize: 13,
                padding: "4px 10px",
                borderRadius: 999,
              }}
            >
              SEAT SHUFFLE
            </span>
            <strong style={{ fontSize: 18, color: "#1e293b" }}>
              スマート席替えメーカー
            </strong>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {step !== "welcome" && (
              <button
                type="button"
                onClick={() => {
                  setErrorMessage("");
                  setSaveNotice("");
                  setEditingTarget(null);
                  setSwapSource(null);
                  setIsSwapMode(false);
                  setManualFeedback("");
                  setStep("welcome");
                }}
                style={{
                  backgroundColor: "#f1f5f9",
                  color: "#334155",
                  border: "1px solid #cbd5e1",
                  borderRadius: 10,
                  padding: "8px 14px",
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                最初に戻る
              </button>
            )}
          </div>
        </header>

        {saveNotice && (
          <div
            className="no-print"
            style={{
              backgroundColor: "#ecfdf5",
              border: "1px solid #6ee7b7",
              color: "#065f46",
              borderRadius: 10,
              padding: "9px 14px",
              fontSize: 13,
              fontWeight: 700,
              marginBottom: 16,
            }}
          >
            {saveNotice}
          </div>
        )}

        {step === "welcome" && (
          <section style={{ textAlign: "center", padding: "12px 8px" }}>
            <h1
              style={{
                fontSize: 34,
                fontWeight: 800,
                color: "#0f172a",
                margin: "0 0 12px",
              }}
            >
              ようこそ！
            </h1>
            <p
              style={{
                fontSize: 16,
                color: "#475569",
                lineHeight: 1.7,
                maxWidth: 560,
                margin: "0 auto 28px",
              }}
            >
              用途に合わせて席替えを作成できます。入力内容はブラウザに自動保存されます。
            </p>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
                gap: 20,
                maxWidth: 720,
                margin: "0 auto 24px",
              }}
            >
              <button
                type="button"
                onClick={() => {
                  setErrorMessage("");
                  setSaveNotice("");
                  setManualFeedback("");
                  setStep("school-roster");
                }}
                style={{
                  backgroundColor: "#eef2ff",
                  border: "2px solid #6366f1",
                  borderRadius: 16,
                  padding: "24px 20px",
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                <div
                  style={{
                    fontSize: 22,
                    fontWeight: 800,
                    color: "#1e1b4b",
                    marginBottom: 6,
                  }}
                >
                  学校用の席替え
                </div>
                <div style={{ fontSize: 14, color: "#312e81", lineHeight: 1.5 }}>
                  名簿を表に入力し、席の形を決めて配置します。
                </div>
              </button>

              <button
                type="button"
                onClick={() => {
                  setErrorMessage("");
                  setSaveNotice("");
                  setStep("dinner-setup");
                }}
                style={{
                  backgroundColor: "#fffbeb",
                  border: "2px solid #f59e0b",
                  borderRadius: 16,
                  padding: "24px 20px",
                  textAlign: "left",
                  cursor: "pointer",
                }}
              >
                <div
                  style={{
                    fontSize: 22,
                    fontWeight: 800,
                    color: "#451a03",
                    marginBottom: 6,
                  }}
                >
                  食事会用の席替え
                </div>
                <div style={{ fontSize: 14, color: "#78350f", lineHeight: 1.5 }}>
                  テーブル数と定員を決めて、席番号つきで割り振ります。
                </div>
              </button>
            </div>

            <button
              type="button"
              onClick={handleResetSavedData}
              style={{
                backgroundColor: "#f8fafc",
                color: "#64748b",
                border: "1px solid #cbd5e1",
                borderRadius: 8,
                padding: "6px 12px",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              自動保存データを初期化
            </button>
          </section>
        )}

        {step === "dinner-setup" && (
          <section>
            <h2 style={{ fontSize: 26, fontWeight: 800, margin: "0 0 8px" }}>
              テーブルの数と各テーブルの人数
            </h2>
            <p style={{ color: "#475569", margin: "0 0 20px" }}>
              テーブルごとの座る人数を設定してください。
            </p>

            <div
              style={{
                backgroundColor: "#f8fafc",
                border: "1px solid #cbd5e1",
                borderRadius: 14,
                padding: 18,
                marginBottom: 20,
              }}
            >
              <label
                htmlFor="dinner-table-count"
                style={{
                  display: "block",
                  fontWeight: 700,
                  fontSize: 16,
                  marginBottom: 8,
                }}
              >
                テーブルの数（1〜20）
              </label>
              <input
                id="dinner-table-count"
                type="number"
                min={1}
                max={20}
                value={tableCount}
                onChange={(e) => handleTableCountChange(Number(e.target.value))}
                style={{
                  width: 140,
                  padding: "10px 14px",
                  fontSize: 18,
                  fontWeight: 700,
                  borderRadius: 10,
                  border: "2px solid #94a3b8",
                  backgroundColor: "#ffffff",
                }}
              />
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(185px, 1fr))",
                gap: 14,
                marginBottom: 20,
              }}
            >
              {capacities.map((cap, idx) => {
                const accent = TABLE_ACCENTS[idx % TABLE_ACCENTS.length];
                return (
                  <div
                    key={idx}
                    style={{
                      backgroundColor: accent.bg,
                      border: `2px solid ${accent.border}`,
                      borderRadius: 14,
                      padding: 14,
                    }}
                  >
                    <label
                      htmlFor={`dinner-cap-${idx}`}
                      style={{
                        display: "block",
                        fontWeight: 800,
                        fontSize: 16,
                        color: accent.text,
                        marginBottom: 8,
                      }}
                    >
                      テーブル {idx + 1}
                    </label>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input
                        id={`dinner-cap-${idx}`}
                        type="number"
                        min={1}
                        max={30}
                        value={cap}
                        onChange={(e) =>
                          handleCapacityChange(idx, Number(e.target.value))
                        }
                        style={{
                          width: 84,
                          padding: "8px 10px",
                          fontSize: 16,
                          fontWeight: 700,
                          borderRadius: 8,
                          border: "1px solid #94a3b8",
                          backgroundColor: "#ffffff",
                        }}
                      />
                      <span style={{ fontWeight: 700, color: accent.text }}>
                        人座る
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div
              style={{
                backgroundColor: "#fffbeb",
                border: "1px solid #fcd34d",
                borderRadius: 14,
                padding: 16,
                marginBottom: 20,
              }}
            >
              <div
                style={{
                  fontWeight: 800,
                  fontSize: 15,
                  color: "#451a03",
                  marginBottom: 8,
                }}
              >
                余り人数の割り振り方法
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => setOverflowMode("last-table")}
                  style={{
                    backgroundColor:
                      overflowMode === "last-table" ? "#b45309" : "#ffffff",
                    color:
                      overflowMode === "last-table" ? "#ffffff" : "#451a03",
                    border: "1.5px solid #b45309",
                    borderRadius: 10,
                    padding: "8px 14px",
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  最後のテーブルにまとめる
                </button>
                <button
                  type="button"
                  onClick={() => setOverflowMode("distribute-evenly")}
                  style={{
                    backgroundColor:
                      overflowMode === "distribute-evenly"
                        ? "#b45309"
                        : "#ffffff",
                    color:
                      overflowMode === "distribute-evenly"
                        ? "#ffffff"
                        : "#451a03",
                    border: "1.5px solid #b45309",
                    borderRadius: 10,
                    padding: "8px 14px",
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  各テーブルに均等に追加する
                </button>
              </div>
            </div>

            <div
              style={{
                backgroundColor: "#ecfdf5",
                border: "1px solid #6ee7b7",
                color: "#065f46",
                borderRadius: 12,
                padding: "12px 16px",
                fontWeight: 700,
                marginBottom: 22,
              }}
            >
              合計 {tableCount} テーブル ／ 定員合計 {dinnerTotalCapacity} 人分
            </div>

            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => setStep("welcome")}
                style={{
                  backgroundColor: "#e2e8f0",
                  color: "#1e293b",
                  border: "none",
                  borderRadius: 12,
                  padding: "12px 20px",
                  fontSize: 15,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                戻る
              </button>
              <button
                type="button"
                onClick={() => {
                  setErrorMessage("");
                  setStep("dinner-names");
                }}
                style={{
                  backgroundColor: "#047857",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: 12,
                  padding: "12px 24px",
                  fontSize: 16,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                次へ：名前を入力
              </button>
            </div>
          </section>
        )}

        {step === "dinner-names" && (
          <section>
            <h2 style={{ fontSize: 26, fontWeight: 800, margin: "0 0 8px" }}>
              参加者を入力してください
            </h2>
            <p style={{ color: "#475569", margin: "0 0 14px" }}>
              1行に1人ずつ名前を入力してください。
            </p>

            <div
              style={{
                display: "flex",
                gap: 12,
                flexWrap: "wrap",
                marginBottom: 12,
                fontSize: 14,
                fontWeight: 700,
              }}
            >
              <span
                style={{
                  backgroundColor: "#eef2ff",
                  color: "#3730a3",
                  padding: "6px 12px",
                  borderRadius: 8,
                }}
              >
                入力人数：{parsedDinnerNames.length} 人
              </span>
              <span
                style={{
                  backgroundColor: "#ecfdf5",
                  color: "#065f46",
                  padding: "6px 12px",
                  borderRadius: 8,
                }}
              >
                定員合計：{dinnerTotalCapacity} 人
              </span>
              {parsedDinnerNames.length > dinnerTotalCapacity && (
                <span
                  style={{
                    backgroundColor: "#fef2f2",
                    color: "#b91c1c",
                    padding: "6px 12px",
                    borderRadius: 8,
                  }}
                >
                  余り：{parsedDinnerNames.length - dinnerTotalCapacity} 人
                </span>
              )}
            </div>

            <textarea
              rows={10}
              value={rawDinnerNames}
              onChange={(e) => setRawDinnerNames(e.target.value)}
              style={{
                width: "100%",
                boxSizing: "border-box",
                padding: 14,
                fontSize: 16,
                lineHeight: 1.6,
                borderRadius: 12,
                border: "2px solid #94a3b8",
                backgroundColor: "#f8fafc",
              }}
            />

            {errorMessage && (
              <div
                style={{
                  marginTop: 12,
                  backgroundColor: "#fef2f2",
                  border: "1px solid #fca5a5",
                  color: "#b91c1c",
                  padding: "10px 14px",
                  borderRadius: 10,
                  fontWeight: 700,
                }}
              >
                {errorMessage}
              </div>
            )}

            <div
              style={{
                display: "flex",
                gap: 12,
                flexWrap: "wrap",
                marginTop: 20,
              }}
            >
              <button
                type="button"
                onClick={() => setStep("dinner-setup")}
                style={{
                  backgroundColor: "#e2e8f0",
                  color: "#1e293b",
                  border: "none",
                  borderRadius: 12,
                  padding: "12px 20px",
                  fontSize: 15,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                戻る
              </button>
              <button
                type="button"
                onClick={handleAssignDinnerSeats}
                style={{
                  backgroundColor: "#b45309",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: 12,
                  padding: "12px 26px",
                  fontSize: 16,
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                席替えを実行する
              </button>
            </div>
          </section>
        )}

        {step === "dinner-result" && (
          <section>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 12,
                marginBottom: 16,
              }}
            >
              <div className="no-print">
                <h2 style={{ fontSize: 26, fontWeight: 800, margin: "0 0 4px" }}>
                  食事会 席替え結果
                </h2>
              </div>
              <div
                className="no-print"
                style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
              >
                <button
                  type="button"
                  onClick={() => setStep("dinner-names")}
                  style={{
                    backgroundColor: "#e2e8f0",
                    color: "#1e293b",
                    border: "none",
                    borderRadius: 10,
                    padding: "9px 14px",
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  名簿を修正
                </button>
                <button
                  type="button"
                  onClick={handleAssignDinnerSeats}
                  style={{
                    backgroundColor: "#047857",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: 10,
                    padding: "9px 14px",
                    fontSize: 13,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  もう一度シャッフル
                </button>
                <button
                  type="button"
                  onClick={handleReassignDinnerSeatNumbers}
                  style={{
                    backgroundColor: "#b45309",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: 10,
                    padding: "9px 14px",
                    fontSize: 13,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  席番号を振り直す
                </button>
                <button
                  type="button"
                  onClick={handleExportDinnerPng}
                  style={{
                    backgroundColor: "#0284c7",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: 10,
                    padding: "9px 14px",
                    fontSize: 13,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  PNG保存
                </button>
                <button
                  type="button"
                  onClick={handleExportDinnerCsv}
                  style={{
                    backgroundColor: "#0d9488",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: 10,
                    padding: "9px 14px",
                    fontSize: 13,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  CSV出力
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  style={{
                    backgroundColor: "#4338ca",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: 10,
                    padding: "9px 14px",
                    fontSize: 13,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  PDFで保存
                </button>
              </div>
            </div>

            {dinnerOverflowCount > 0 && (
              <div
                className="no-print"
                style={{
                  backgroundColor: "#fffbeb",
                  border: "1px solid #f59e0b",
                  color: "#92400e",
                  borderRadius: 12,
                  padding: "10px 14px",
                  fontSize: 13,
                  fontWeight: 700,
                  marginBottom: 16,
                }}
              >
                定員より {dinnerOverflowCount} 人多かったため、
                {overflowMode === "distribute-evenly"
                  ? "各テーブルに均等に追加しました。"
                  : "最後のテーブルにまとめました。"}
              </div>
            )}

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))",
                gap: 18,
              }}
            >
              {dinnerTables.map((table) => {
                const accent =
                  TABLE_ACCENTS[(table.tableNumber - 1) % TABLE_ACCENTS.length];
                return (
                  <div
                    key={table.tableNumber}
                    style={{
                      backgroundColor: accent.bg,
                      border: `2px solid ${accent.border}`,
                      borderRadius: 16,
                      padding: 18,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: 12,
                      }}
                    >
                      <span
                        style={{
                          backgroundColor: accent.badgeBg,
                          color: "#ffffff",
                          fontWeight: 800,
                          fontSize: 15,
                          padding: "4px 12px",
                          borderRadius: 999,
                        }}
                      >
                        テーブル {table.tableNumber}
                      </span>
                      <span
                        style={{
                          fontSize: 13,
                          fontWeight: 700,
                          color: accent.text,
                        }}
                      >
                        {table.members.length} / {table.capacity} 人
                      </span>
                    </div>

                    {table.members.length > 0 ? (
                      <ol
                        style={{
                          listStyle: "none",
                          padding: 0,
                          margin: 0,
                          display: "flex",
                          flexDirection: "column",
                          gap: 8,
                        }}
                      >
                        {table.members.map((person, seatIdx) => (
                          <li
                            key={`${table.tableNumber}-${person}-${seatIdx}`}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 10,
                              backgroundColor: "#ffffff",
                              border: "1px solid rgba(15, 23, 42, 0.12)",
                              borderRadius: 10,
                              padding: "10px 12px",
                            }}
                          >
                            <span
                              style={{
                                backgroundColor: accent.bg,
                                border: `1px solid ${accent.border}`,
                                color: accent.text,
                                fontSize: 12,
                                fontWeight: 800,
                                padding: "3px 8px",
                                borderRadius: 6,
                                flexShrink: 0,
                              }}
                            >
                              席 {seatIdx + 1}
                            </span>
                            <span
                              style={{
                                fontSize: 17,
                                fontWeight: 700,
                                color: "#0f172a",
                                wordBreak: "break-word",
                              }}
                            >
                              {person}
                            </span>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      <p
                        style={{
                          margin: 0,
                          fontSize: 14,
                          color: accent.text,
                          fontWeight: 600,
                        }}
                      >
                        割り当てなし
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {step === "school-roster" && (
          <section>
            <h2 style={{ fontSize: 26, fontWeight: 800, margin: "0 0 6px" }}>
              名簿の入力とモード選択
            </h2>
            <p style={{ color: "#475569", margin: "0 0 16px" }}>
              表に直接入力するか、1列ずつまたは複数列まとめて貼り付けてください（自動保存されます）。
            </p>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 10,
                marginBottom: 12,
              }}
            >
              <span
                style={{
                  backgroundColor: "#eef2ff",
                  color: "#3730a3",
                  fontWeight: 700,
                  fontSize: 14,
                  padding: "6px 12px",
                  borderRadius: 8,
                }}
              >
                登録人数：{activeStudents.length} 人
              </span>

              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={handleAddRosterRow}
                  style={{
                    backgroundColor: "#0284c7",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: 8,
                    padding: "7px 12px",
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  ＋ 行を追加
                </button>
                <button
                  type="button"
                  onClick={handleClearRosterRows}
                  style={{
                    backgroundColor: "#f1f5f9",
                    color: "#475569",
                    border: "1px solid #cbd5e1",
                    borderRadius: 8,
                    padding: "7px 12px",
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  表を空にする
                </button>
              </div>
            </div>

            <div
              style={{
                maxHeight: 320,
                overflowY: "auto",
                border: "2px solid #cbd5e1",
                borderRadius: 12,
                backgroundColor: "#ffffff",
                marginBottom: 22,
              }}
            >
              <table
                style={{
                  width: "100%",
                  borderCollapse: "collapse",
                  fontSize: 14,
                }}
              >
                <thead>
                  <tr
                    style={{
                      backgroundColor: "#eef2ff",
                      color: "#1e1b4b",
                      position: "sticky",
                      top: 0,
                      zIndex: 1,
                    }}
                  >
                    <th
                      style={{
                        textAlign: "left",
                        padding: "9px 10px",
                        borderBottom: "1px solid #cbd5e1",
                        width: 110,
                      }}
                    >
                      出席番号
                    </th>
                    <th
                      style={{
                        textAlign: "left",
                        padding: "9px 10px",
                        borderBottom: "1px solid #cbd5e1",
                      }}
                    >
                      名前
                    </th>
                    <th
                      style={{
                        textAlign: "left",
                        padding: "9px 10px",
                        borderBottom: "1px solid #cbd5e1",
                      }}
                    >
                      ふりがな
                    </th>
                    <th
                      style={{
                        textAlign: "center",
                        padding: "9px 8px",
                        borderBottom: "1px solid #cbd5e1",
                        width: 56,
                      }}
                    >
                      削除
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rosterRows.map((row, rIdx) => (
                    <tr key={row.id}>
                      <td
                        style={{
                          padding: "5px 8px",
                          borderBottom: "1px solid #f1f5f9",
                        }}
                      >
                        <input
                          type="text"
                          value={row.number}
                          onChange={(e) =>
                            handleRosterFieldChange(
                              rIdx,
                              "number",
                              e.target.value
                            )
                          }
                          onPaste={(e) => handleRosterPaste(e, rIdx, 0)}
                          placeholder="番号"
                          style={{
                            width: "100%",
                            boxSizing: "border-box",
                            padding: "7px 9px",
                            fontSize: 14,
                            fontWeight: 700,
                            borderRadius: 8,
                            border: "1px solid #cbd5e1",
                            backgroundColor: "#f8fafc",
                          }}
                        />
                      </td>
                      <td
                        style={{
                          padding: "5px 8px",
                          borderBottom: "1px solid #f1f5f9",
                        }}
                      >
                        <input
                          type="text"
                          value={row.name}
                          onChange={(e) =>
                            handleRosterFieldChange(rIdx, "name", e.target.value)
                          }
                          onPaste={(e) => handleRosterPaste(e, rIdx, 1)}
                          placeholder="名前を入力"
                          style={{
                            width: "100%",
                            boxSizing: "border-box",
                            padding: "7px 9px",
                            fontSize: 14,
                            fontWeight: 700,
                            borderRadius: 8,
                            border: "1px solid #cbd5e1",
                            backgroundColor: "#f8fafc",
                          }}
                        />
                      </td>
                      <td
                        style={{
                          padding: "5px 8px",
                          borderBottom: "1px solid #f1f5f9",
                        }}
                      >
                        <input
                          type="text"
                          value={row.furigana}
                          onChange={(e) =>
                            handleRosterFieldChange(
                              rIdx,
                              "furigana",
                              e.target.value
                            )
                          }
                          onPaste={(e) => handleRosterPaste(e, rIdx, 2)}
                          placeholder="ふりがな"
                          style={{
                            width: "100%",
                            boxSizing: "border-box",
                            padding: "7px 9px",
                            fontSize: 14,
                            borderRadius: 8,
                            border: "1px solid #cbd5e1",
                            backgroundColor: "#f8fafc",
                          }}
                        />
                      </td>
                      <td
                        style={{
                          padding: "5px 6px",
                          borderBottom: "1px solid #f1f5f9",
                          textAlign: "center",
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => handleRemoveRosterRow(rIdx)}
                          title="この行を削除"
                          style={{
                            backgroundColor: "#fee2e2",
                            color: "#b91c1c",
                            border: "1px solid #fca5a5",
                            borderRadius: 6,
                            padding: "5px 8px",
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: "pointer",
                          }}
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ marginBottom: 24 }}>
              <div
                style={{
                  fontWeight: 800,
                  fontSize: 16,
                  marginBottom: 10,
                  color: "#0f172a",
                }}
              >
                席替えモードを選択
              </div>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(230px, 1fr))",
                  gap: 14,
                }}
              >
                <button
                  type="button"
                  onClick={() => setSchoolMode("random")}
                  style={{
                    backgroundColor: schoolMode === "random" ? "#eef2ff" : "#f8fafc",
                    border:
                      schoolMode === "random"
                        ? "2.5px solid #4338ca"
                        : "1.5px solid #cbd5e1",
                    borderRadius: 14,
                    padding: "16px 18px",
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                >
                  <div
                    style={{
                      fontSize: 17,
                      fontWeight: 800,
                      color: "#1e1b4b",
                      marginBottom: 4,
                    }}
                  >
                    ランダムに席替えする
                  </div>
                  <div style={{ fontSize: 13, color: "#475569" }}>
                    ONの机の数と名簿人数が一致したときにランダム配置します。
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setSchoolMode("manual")}
                  style={{
                    backgroundColor: schoolMode === "manual" ? "#fef3c7" : "#f8fafc",
                    border:
                      schoolMode === "manual"
                        ? "2.5px solid #d97706"
                        : "1.5px solid #cbd5e1",
                    borderRadius: 14,
                    padding: "16px 18px",
                    textAlign: "left",
                    cursor: "pointer",
                  }}
                >
                  <div
                    style={{
                      fontSize: 17,
                      fontWeight: 800,
                      color: "#451a03",
                      marginBottom: 4,
                    }}
                  >
                    手動で席替えする
                  </div>
                  <div style={{ fontSize: 13, color: "#78350f" }}>
                    空の座席表を表示し、クリックで番号・名前・ふりがなから配置します。
                  </div>
                </button>
              </div>
            </div>

            {errorMessage && (
              <div
                style={{
                  marginBottom: 16,
                  backgroundColor: "#fef2f2",
                  border: "1px solid #fca5a5",
                  color: "#b91c1c",
                  padding: "10px 14px",
                  borderRadius: 10,
                  fontWeight: 700,
                }}
              >
                {errorMessage}
              </div>
            )}

            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <button
                type="button"
                onClick={() => setStep("welcome")}
                style={{
                  backgroundColor: "#e2e8f0",
                  color: "#1e293b",
                  border: "none",
                  borderRadius: 12,
                  padding: "12px 20px",
                  fontSize: 15,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                戻る
              </button>
              <button
                type="button"
                onClick={() => {
                  if (schoolMode === "random" && activeStudents.length === 0) {
                    setErrorMessage("ランダムモードでは名前を1人以上入力してください。");
                    return;
                  }
                  setErrorMessage("");
                  setStep("school-layout");
                }}
                style={{
                  backgroundColor: "#4338ca",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: 12,
                  padding: "12px 24px",
                  fontSize: 16,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                次へ：席の形を決める
              </button>
            </div>
          </section>
        )}

        {step === "school-layout" && (
          <section>
            <h2 style={{ fontSize: 26, fontWeight: 800, margin: "0 0 6px" }}>
              席の形を決めてください
            </h2>
            <p style={{ color: "#475569", margin: "0 0 16px" }}>
              机をクリックすると<strong>ON</strong>と<strong>OFF</strong>を切り替えられます。
            </p>

            <div
              style={{
                display: "flex",
                gap: 12,
                flexWrap: "wrap",
                alignItems: "center",
                marginBottom: 18,
              }}
            >
              <span
                style={{
                  backgroundColor: "#eef2ff",
                  border: "1px solid #a5b4fc",
                  color: "#1e1b4b",
                  fontWeight: 800,
                  fontSize: 15,
                  padding: "8px 14px",
                  borderRadius: 10,
                }}
              >
                ONの机：{enabledSeatCount} 席（{rowCount}行 × {colCount}列）
              </span>

              {schoolMode === "random" ? (
                <span
                  style={{
                    backgroundColor: isSchoolCountMatched ? "#ecfdf5" : "#fef2f2",
                    border: `1px solid ${isSchoolCountMatched ? "#6ee7b7" : "#fca5a5"}`,
                    color: isSchoolCountMatched ? "#065f46" : "#b91c1c",
                    fontWeight: 800,
                    fontSize: 15,
                    padding: "8px 14px",
                    borderRadius: 10,
                  }}
                >
                  名簿：{activeStudents.length} 人{" "}
                  {isSchoolCountMatched
                    ? "（一致）"
                    : `（${activeStudents.length - enabledSeatCount > 0 ? `あと ${activeStudents.length - enabledSeatCount} 席必要` : `${enabledSeatCount - activeStudents.length} 席多い`}）`}
                </span>
              ) : (
                <span
                  style={{
                    backgroundColor: "#fffbeb",
                    border: "1px solid #fcd34d",
                    color: "#92400e",
                    fontWeight: 700,
                    fontSize: 14,
                    padding: "8px 14px",
                    borderRadius: 10,
                  }}
                >
                  手動モード：空の座席表を表示します
                </span>
              )}
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr auto",
                gap: 12,
                alignItems: "stretch",
              }}
            >
              <div>
                <div
                  style={{
                    backgroundColor: "#14532d",
                    border: "4px solid #92400e",
                    borderRadius: 10,
                    color: "#f8fafc",
                    textAlign: "center",
                    fontWeight: 800,
                    fontSize: 18,
                    letterSpacing: "0.25em",
                    padding: "10px 16px",
                    marginBottom: 18,
                    boxShadow: "0 4px 10px rgba(20, 83, 45, 0.2)",
                  }}
                >
                  黒 板
                </div>

                <div
                  style={{
                    overflowX: "auto",
                    padding: 12,
                    backgroundColor: "#f8fafc",
                    border: "1px solid #cbd5e1",
                    borderRadius: 14,
                  }}
                >
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: `repeat(${colCount}, minmax(76px, 1fr))`,
                      gap: 8,
                    }}
                  >
                    {seatGrid.map((row, rIdx) =>
                      row.map((cell, cIdx) => (
                        <button
                          key={cell.id}
                          type="button"
                          onClick={() => handleToggleSeat(rIdx, cIdx)}
                          style={{
                            height: 44,
                            width: "90%",
                            margin: "0 auto",
                            borderRadius: 8,
                            border: cell.enabled
                              ? "2px solid #4f46e5"
                              : "2px dashed #94a3b8",
                            backgroundColor: cell.enabled ? "#e0e7ff" : "#e2e8f0",
                            color: cell.enabled ? "#1e1b4b" : "#64748b",
                            fontWeight: 800,
                            fontSize: 12,
                            cursor: "pointer",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                          }}
                        >
                          {cell.enabled ? "ON" : "OFF"}
                        </button>
                      ))
                    )}
                  </div>
                </div>
              </div>

              <div
                style={{
                  display: "flex",
                  flexDirection: "row",
                  gap: 8,
                  alignItems: "stretch",
                }}
              >
                <button
                  type="button"
                  onClick={handleAddColumn}
                  style={{
                    backgroundColor: "#0284c7",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: 12,
                    padding: "14px 10px",
                    fontSize: 13,
                    fontWeight: 800,
                    cursor: "pointer",
                    writingMode: "vertical-rl",
                    letterSpacing: "0.08em",
                    minHeight: 220,
                  }}
                >
                  ＋ 列を追加
                </button>
                <button
                  type="button"
                  disabled={colCount <= 2}
                  onClick={handleRemoveColumn}
                  style={{
                    backgroundColor: colCount <= 2 ? "#cbd5e1" : "#475569",
                    color: colCount <= 2 ? "#64748b" : "#ffffff",
                    border: "none",
                    borderRadius: 12,
                    padding: "14px 10px",
                    fontSize: 13,
                    fontWeight: 800,
                    cursor: colCount <= 2 ? "not-allowed" : "pointer",
                    writingMode: "vertical-rl",
                    letterSpacing: "0.08em",
                    minHeight: 220,
                  }}
                >
                  − 列を減らす
                </button>
              </div>
            </div>

            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 10,
                marginTop: 12,
              }}
            >
              <button
                type="button"
                onClick={handleAddRow}
                style={{
                  width: "100%",
                  backgroundColor: "#0d9488",
                  color: "#ffffff",
                  border: "none",
                  borderRadius: 12,
                  padding: "12px 16px",
                  fontSize: 15,
                  fontWeight: 800,
                  cursor: "pointer",
                }}
              >
                ＋ 行を追加
              </button>
              <button
                type="button"
                disabled={rowCount <= 1}
                onClick={handleRemoveRow}
                style={{
                  width: "100%",
                  backgroundColor: rowCount <= 1 ? "#cbd5e1" : "#475569",
                  color: rowCount <= 1 ? "#64748b" : "#ffffff",
                  border: "none",
                  borderRadius: 12,
                  padding: "12px 16px",
                  fontSize: 15,
                  fontWeight: 800,
                  cursor: rowCount <= 1 ? "not-allowed" : "pointer",
                }}
              >
                − 行を減らす
              </button>
            </div>

            <div
              style={{
                display: "flex",
                gap: 12,
                flexWrap: "wrap",
                marginTop: 22,
              }}
            >
              <button
                type="button"
                onClick={() => setStep("school-roster")}
                style={{
                  backgroundColor: "#e2e8f0",
                  color: "#1e293b",
                  border: "none",
                  borderRadius: 12,
                  padding: "12px 20px",
                  fontSize: 15,
                  fontWeight: 700,
                  cursor: "pointer",
                }}
              >
                戻る
              </button>

              <button
                type="button"
                disabled={schoolMode === "random" && !isSchoolCountMatched}
                onClick={handleStartSchoolSeat}
                style={{
                  backgroundColor:
                    schoolMode === "random" && !isSchoolCountMatched
                      ? "#cbd5e1"
                      : "#4338ca",
                  color:
                    schoolMode === "random" && !isSchoolCountMatched
                      ? "#64748b"
                      : "#ffffff",
                  border: "none",
                  borderRadius: 12,
                  padding: "12px 26px",
                  fontSize: 16,
                  fontWeight: 800,
                  cursor:
                    schoolMode === "random" && !isSchoolCountMatched
                      ? "not-allowed"
                      : "pointer",
                }}
              >
                席替え開始
              </button>
            </div>
          </section>
        )}

        {step === "school-result" && (
          <section>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 12,
                marginBottom: 16,
              }}
            >
              <div className="no-print">
                <h2 style={{ fontSize: 26, fontWeight: 800, margin: "0 0 4px" }}>
                  {schoolMode === "random"
                    ? "座席表（ランダム配置）"
                    : "座席表（手動配置）"}
                </h2>
              </div>
              <div
                className="no-print"
                style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setEditingTarget(null);
                    setSwapSource(null);
                    setIsSwapMode(false);
                    setManualFeedback("");
                    setStep("school-layout");
                  }}
                  style={{
                    backgroundColor: "#e2e8f0",
                    color: "#1e293b",
                    border: "none",
                    borderRadius: 10,
                    padding: "9px 14px",
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  陣形に戻る
                </button>

                <button
                  type="button"
                  onClick={() =>
                    setFrontAnchor((prev) =>
                      prev === "top-blackboard"
                        ? "bottom-teacher-desk"
                        : "top-blackboard"
                    )
                  }
                  style={{
                    backgroundColor: "#f1f5f9",
                    color: "#1e293b",
                    border: "1px solid #94a3b8",
                    borderRadius: 10,
                    padding: "9px 14px",
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  前方表示：{frontAnchor === "top-blackboard" ? "黒板（上）" : "教卓（下）"}
                </button>

                {schoolMode === "random" ? (
                  <button
                    type="button"
                    onClick={runRandomSchoolShuffle}
                    style={{
                      backgroundColor: "#047857",
                      color: "#ffffff",
                      border: "none",
                      borderRadius: 10,
                      padding: "9px 14px",
                      fontSize: 13,
                      fontWeight: 800,
                      cursor: "pointer",
                    }}
                  >
                    もう一度シャッフル
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setIsSwapMode((prev) => !prev);
                        setSwapSource(null);
                        setEditingTarget(null);
                        setManualFeedback(
                          !isSwapMode
                            ? "入れ替えモードON：2つの席を順にクリックしてください。"
                            : "入れ替えモードを解除しました。"
                        );
                      }}
                      style={{
                        backgroundColor: isSwapMode ? "#b45309" : "#fef3c7",
                        color: isSwapMode ? "#ffffff" : "#451a03",
                        border: "1.5px solid #d97706",
                        borderRadius: 10,
                        padding: "9px 14px",
                        fontSize: 13,
                        fontWeight: 800,
                        cursor: "pointer",
                      }}
                    >
                      {isSwapMode ? "入れ替え中（解除）" : "席を入れ替える"}
                    </button>
                    <button
                      type="button"
                      onClick={openManualBlankGrid}
                      style={{
                        backgroundColor: "#d97706",
                        color: "#ffffff",
                        border: "none",
                        borderRadius: 10,
                        padding: "9px 14px",
                        fontSize: 13,
                        fontWeight: 800,
                        cursor: "pointer",
                      }}
                    >
                      すべて空欄にリセット
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={handleExportSchoolPng}
                  style={{
                    backgroundColor: "#0284c7",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: 10,
                    padding: "9px 14px",
                    fontSize: 13,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  PNG保存
                </button>
                <button
                  type="button"
                  onClick={handleExportSchoolCsv}
                  style={{
                    backgroundColor: "#0d9488",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: 10,
                    padding: "9px 14px",
                    fontSize: 13,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  CSV出力
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  style={{
                    backgroundColor: "#4338ca",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: 10,
                    padding: "9px 14px",
                    fontSize: 13,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  PDFで保存
                </button>
              </div>
            </div>

            {schoolMode === "manual" && editingTarget && !isSwapMode && (
              <div
                className="no-print"
                style={{
                  backgroundColor: "#fffbeb",
                  border: "2px solid #f59e0b",
                  borderRadius: 14,
                  padding: 16,
                  marginBottom: 16,
                }}
              >
                <div
                  style={{
                    fontWeight: 800,
                    fontSize: 15,
                    color: "#451a03",
                    marginBottom: 8,
                  }}
                >
                  {editingTarget.row + 1} 行・{editingTarget.col + 1} 列の席に入力
                </div>

                <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
                  <input
                    type="text"
                    autoFocus
                    value={manualQuery}
                    onChange={(e) => setManualQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleSaveManualSeat();
                      }
                    }}
                    placeholder="番号・名前・ふりがなで絞り込み"
                    style={{
                      flex: "1 1 260px",
                      padding: "10px 12px",
                      fontSize: 15,
                      fontWeight: 700,
                      borderRadius: 10,
                      border: "2px solid #d97706",
                      backgroundColor: "#ffffff",
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleSaveManualSeat}
                    style={{
                      backgroundColor: "#047857",
                      color: "#ffffff",
                      border: "none",
                      borderRadius: 10,
                      padding: "10px 18px",
                      fontSize: 14,
                      fontWeight: 800,
                      cursor: "pointer",
                    }}
                  >
                    確定
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTarget(null);
                      setManualQuery("");
                    }}
                    style={{
                      backgroundColor: "#e2e8f0",
                      color: "#334155",
                      border: "none",
                      borderRadius: 10,
                      padding: "10px 14px",
                      fontSize: 14,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    キャンセル
                  </button>
                </div>

                {filteredCandidates.length > 0 && (
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {filteredCandidates.map((cand) => (
                      <button
                        key={cand.id}
                        type="button"
                        onClick={() => applyStudentToEditingSeat(cand)}
                        style={{
                          backgroundColor: "#ffffff",
                          border: "1.5px solid #f59e0b",
                          borderRadius: 8,
                          padding: "6px 10px",
                          fontSize: 13,
                          fontWeight: 700,
                          color: "#0f172a",
                          cursor: "pointer",
                        }}
                      >
                        <span style={{ color: "#b45309", marginRight: 6 }}>
                          [{cand.number}]
                        </span>
                        {cand.name}
                        {cand.furigana ? `（${cand.furigana}）` : ""}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {manualFeedback && (
              <div
                className="no-print"
                style={{
                  backgroundColor: "#ecfdf5",
                  border: "1px solid #6ee7b7",
                  color: "#065f46",
                  borderRadius: 10,
                  padding: "10px 14px",
                  fontSize: 14,
                  fontWeight: 700,
                  marginBottom: 16,
                }}
              >
                {manualFeedback}
              </div>
            )}

            {frontAnchor === "top-blackboard" && (
              <div style={{ marginBottom: 18 }}>{frontBanner}</div>
            )}

            <div
              style={{
                overflowX: "auto",
                padding: 14,
                backgroundColor: "#f8fafc",
                border: "1px solid #cbd5e1",
                borderRadius: 14,
              }}
            >
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: `repeat(${resultColCount}, minmax(${seatMinWidthPx}px, 1fr))`,
                  gap: 12,
                }}
              >
                {displayResultRows.map(({ row, actualRowIdx }) =>
                  row.map((cell, cIdx) => {
                    if (!cell.enabled) {
                      return (
                        <div
                          key={cell.id}
                          aria-hidden="true"
                          style={{
                            minHeight: seatMinHeightPx,
                            borderRadius: 10,
                            backgroundColor: "transparent",
                          }}
                        />
                      );
                    }

                    const student = cell.student;
                    const isEditingThis =
                      editingTarget?.row === actualRowIdx &&
                      editingTarget?.col === cIdx;
                    const isSwapSourceThis =
                      swapSource?.row === actualRowIdx &&
                      swapSource?.col === cIdx;

                    return (
                      <div
                        key={cell.id}
                        onClick={() => handleManualSeatClick(actualRowIdx, cIdx)}
                        onDoubleClick={() =>
                          handleManualSeatDoubleClick(actualRowIdx, cIdx)
                        }
                        style={{
                          minHeight: seatMinHeightPx,
                          borderRadius: 10,
                          border:
                            isEditingThis || isSwapSourceThis
                              ? "2.5px solid #d97706"
                              : student
                                ? "2px solid #6366f1"
                                : "2px dashed #94a3b8",
                          backgroundColor:
                            isEditingThis || isSwapSourceThis
                              ? "#fffbeb"
                              : student
                                ? "#ffffff"
                                : "#f1f5f9",
                          boxShadow: student
                            ? "0 2px 6px rgba(15, 23, 42, 0.05)"
                            : "none",
                          padding: "8px 10px",
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          cursor:
                            schoolMode === "manual" ? "pointer" : "default",
                          userSelect: "none",
                        }}
                      >
                        {student ? (
                          <>
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 800,
                                color: "#4338ca",
                                backgroundColor: "#eef2ff",
                                borderRadius: 6,
                                padding: "2px 6px",
                                lineHeight: 1.2,
                                flexShrink: 0,
                              }}
                            >
                              {student.number}
                            </span>

                            <div
                              style={{
                                flex: 1,
                                minWidth: 0,
                                display: "flex",
                                flexDirection: "column",
                                justifyContent: "center",
                              }}
                            >
                              <div
                                style={{
                                  fontSize: 10,
                                  color: "#64748b",
                                  lineHeight: 1.25,
                                  wordBreak: "break-word",
                                }}
                              >
                                {student.furigana || " "}
                              </div>
                              <div
                                style={{
                                  fontSize: 15,
                                  fontWeight: 800,
                                  color: "#0f172a",
                                  lineHeight: 1.3,
                                  wordBreak: "break-word",
                                }}
                              >
                                {student.name}
                              </div>
                            </div>
                          </>
                        ) : (
                          <div
                            style={{
                              width: "100%",
                              textAlign: "center",
                              fontSize: 12,
                              fontWeight: 700,
                              color: "#64748b",
                            }}
                          >
                            {schoolMode === "manual" ? "クリックして入力" : ""}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {frontAnchor === "bottom-teacher-desk" && (
              <div style={{ marginTop: 18 }}>{frontBanner}</div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}