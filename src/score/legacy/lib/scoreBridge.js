/**
 * scoreBridge.js — AINote (ainote-song-v1) ↔ GuitarScaleMixer (GuitarScore) 雙向轉換與驗證層
 * 零第三方相依，可直接用於 Vite/React (guitar-scale-mixer)、純瀏覽器 JS 或 Node.js。
 */

const NOTE_PC_SHARP = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const NOTE_PC_FLAT = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
const DEGREE_SEMI = { 1: 0, 2: 2, 3: 4, 4: 5, 5: 7, 6: 9, 7: 11 };
const KEY_TO_SEMI = {
    C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3,
    E: 4, Fb: 4, "E#": 5, F: 5, "F#": 6, Gb: 6,
    G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10,
    B: 11, Cb: 11, "B#": 0,
};

const round4 = (n) => Math.round(n * 10000) / 10000;

export function midiToScientific(midi, accidental = "") {
    const pc = ((midi % 12) + 12) % 12;
    const oct = Math.floor(midi / 12) - 1;
    const table = accidental === "b" ? NOTE_PC_FLAT : NOTE_PC_SHARP;
    return `${table[pc]}${oct}`;
}

export function midiToPitchClass(midi, accidental = "") {
    const pc = ((midi % 12) + 12) % 12;
    const table = accidental === "b" ? NOTE_PC_FLAT : NOTE_PC_SHARP;
    return table[pc];
}

export function formatAINoteDisplay(jianpu, relOctave = 0, accidental = "") {
    const accPrefix = accidental === "#" ? "#" : (accidental === "b" ? "♭" : "");
    const dots = relOctave > 0
        ? "\u0307".repeat(relOctave)
        : (relOctave < 0 ? "\u0323".repeat(Math.abs(relOctave)) : "");
    return `${accPrefix}${jianpu}${dots}`;
}

export function formatGuitarScoreDisplay(jianpu, gsmOctave = 4, accidental = "") {
    const rel = gsmOctave - 4;
    const accSuffix = accidental === "#" ? "#" : (accidental === "b" ? "b" : "");
    if (rel < 0) return `${"_".repeat(Math.abs(rel))}${jianpu}${accSuffix}`;
    if (rel > 0) return `${jianpu}${".".repeat(rel)}${accSuffix}`;
    return `${jianpu}${accSuffix}`;
}

export function parseGuitarScoreDisplay(displayStr) {
    const s = String(displayStr ?? "").trim();
    const leadMatch = s.match(/^_*/);
    const underscores = leadMatch ? leadMatch[0].length : 0;
    let body = s.slice(underscores);

    let accidental = "";
    if (body.endsWith("#") || body.endsWith("♯")) {
        accidental = "#";
        body = body.slice(0, -1);
    } else if (body.endsWith("b") || body.endsWith("♭")) {
        accidental = "b";
        body = body.slice(0, -1);
    } else if (body.startsWith("#") || body.startsWith("♯")) {
        accidental = "#";
        body = body.slice(1);
    } else if (body.startsWith("b") || body.startsWith("♭")) {
        accidental = "b";
        body = body.slice(1);
    }

    const dotMatches = body.match(/[.·・]/g);
    const highDots = dotMatches ? dotMatches.length : 0;
    const degreeStr = body.replace(/[.·・]/g, "");
    return { degreeStr, relOctave: highDots - underscores, accidental };
}

export function expectedBeatsForTimeSig(timeSignature) {
    const parts = String(timeSignature || "4/4").split("/").map(Number);
    if (parts.length !== 2 || !parts[0] || !parts[1]) return 4;
    return (parts[0] * 4) / parts[1];
}

/** 偵測 JSON 格式：'ainote-song-v1' | 'guitar-score' | 'unknown' */
export function detectScoreFormat(raw) {
    if (!raw || typeof raw !== "object") return "unknown";
    if (raw.schemaVersion === "ainote-song-v1") return "ainote-song-v1";
    if (raw.data && Array.isArray(raw.data.notes)) return "guitar-score";
    return "unknown";
}

/** 驗證 ainote-song-v1 結構與小節拍數 */
export function validateAINoteSong(song) {
    const errors = [];
    const warnings = [];

    if (!song || song.schemaVersion !== "ainote-song-v1") {
        errors.push(`不支援的 schemaVersion：${String(song?.schemaVersion)}`);
        return { errors, warnings };
    }
    if (!song.meta?.title || !song.meta?.tempo) {
        errors.push("缺少必要的 meta.title 或 meta.tempo");
    }
    if (!Array.isArray(song.sections) || song.sections.length === 0) {
        errors.push("缺少 sections 或 sections 為空陣列");
    }

    const sectionIds = new Set((song.sections || []).map((s) => s.id));
    for (const step of song.roadmap || []) {
        if (!sectionIds.has(step.sectionId)) {
            errors.push(`roadmap 引用了不存在的段落 id：${step.sectionId}`);
        }
    }

    for (const sec of song.sections || []) {
        for (const m of sec.measures || []) {
            const ts = m.timeSignature || song.meta?.defaultTimeSignature || "4/4";
            const target = expectedBeatsForTimeSig(ts);
            const events = m.events || [];
            const sum = events.reduce((acc, ev) => acc + (Number(ev.durationBeats) || 0), 0);
            if (Math.abs(sum - target) > 0.002) {
                errors.push(`小節 ${m.measure} (${sec.id}, ${ts}) 拍數總和 = ${round4(sum)}，應為 ${target}`);
            }
            for (const ch of m.chords || []) {
                if (ch.atBeat < 0 || ch.atBeat >= target) {
                    errors.push(`小節 ${m.measure} 和弦 ${ch.symbol} 的 atBeat = ${ch.atBeat} 超出範圍 [0, ${target})`);
                }
                if (!(ch.symbol in (song.chordLibrary || {}))) {
                    warnings.push(`小節 ${m.measure} 和弦 "${ch.symbol}" 未收錄在 chordLibrary`);
                }
            }
        }
    }
    return { errors, warnings };
}

/** GuitarScaleMixer (GuitarScore JSON) -> AINote (ainote-song-v1) */
export function guitarScoreToAINote(raw, options = {}) {
    const data = raw?.data || {};
    const notes = Array.isArray(data.notes) ? data.notes : [];
    const key = data.key || "C";
    const scaleType = data.scaleType || "Major";
    const tempo = Number(data.tempo) || 120;
    const startString = data.startString ?? 4;
    const octaveOffset = data.octaveOffset ?? 0;
    const ext = data.ainoteExtension || null;

    const gsmMeta = {
        originalName: raw?.name || "GuitarScore",
        rawText: data.text || "",
        scaleType,
        startString,
        octaveOffset,
    };
    for (const k of ["youtubeUrl", "showYoutube", "youtubeLayout", "viewMode", "ticksPerBeat"]) {
        if (k in data) gsmMeta[k] = data[k];
    }

    const ticksPerBeat = Number(data.ticksPerBeat) || 1;
    const slotBeat = 1 / ticksPerBeat;

    const warnings = [];
    const measures = [];
    let currentEvents = [];
    let measureNo = 1;
    let barIdx = 0;

    const extMeasures = ext?.measures || [];
    const hasExplicitDurations = notes.some(
        (t) => t && !t.isSeparator && !t.isExtension && typeof t.durationBeats === "number"
    );

    const flushMeasure = () => {
        if (!currentEvents.length) return;
        const em = extMeasures[barIdx] || null;
        let cursor = 0;
        for (const ev of currentEvents) {
            ev.startBeat = round4(cursor);
            cursor += ev.durationBeats;
        }
        const totalBeats = round4(cursor);
        const ts = em?.timeSignature
            ? em.timeSignature
            : (totalBeats >= 1 && Math.abs(totalBeats - Math.round(totalBeats)) < 1e-6
                ? `${Math.round(totalBeats)}/4`
                : "4/4");

        const mObj = {
            measure: em?.measure ?? measureNo,
            timeSignature: ts,
            chords: em?.chords ? em.chords.slice() : [],
            events: currentEvents.map(({ _hasExplicitDur, ...rest }) => rest),
        };
        for (const fk of ["repeatStart", "repeatEnd", "dalSegnoMark", "expression", "fermata", "note", "lyricsLine1", "lyricsLine2"]) {
            if (em && fk in em) mObj[fk] = em[fk];
        }
        measures.push(mObj);
        currentEvents = [];
        measureNo += 1;
        barIdx += 1;
    };

    for (const tok of notes) {
        if (!tok) continue;
        const jpStr = String(tok.jianpu ?? "").trim();

        if (tok.isSeparator || jpStr === "|") {
            flushMeasure();
            continue;
        }
        if (tok.isPaddingRest) {
            // slot-compact / grid-16th 為了視覺對齊產生的補白休止格，已有 explicit durationBeats 時略過
            continue;
        }
        if (tok.isExtension || jpStr === "-") {
            if (currentEvents.length > 0) {
                const prev = currentEvents[currentEvents.length - 1];
                if (!prev._hasExplicitDur) {
                    prev.durationBeats = round4(prev.durationBeats + slotBeat);
                }
            } else {
                warnings.push(`小節 ${measureNo} 開頭出現孤立延長記號 (${tok.displayStr || "-"})，已略過`);
            }
            continue;
        }
        if (tok.isRest || jpStr === "0") {
            const hasDur = typeof tok.durationBeats === "number";
            const dur = hasDur ? tok.durationBeats : slotBeat;
            currentEvents.push({
                type: "rest",
                jianpu: 0,
                display: "0",
                durationBeats: round4(dur),
                startBeat: 0,
                _hasExplicitDur: hasDur,
            });
            continue;
        }

        // 一般音符（相容缺少 isNote 的舊檔如 幸子.json、秋風夜雨.json）
        const parsedDisp = parseGuitarScoreDisplay(tok.displayStr ?? jpStr);
        const jpNum = /^\d+$/.test(jpStr)
            ? Number(jpStr)
            : (/^\d+$/.test(parsedDisp.degreeStr) ? Number(parsedDisp.degreeStr) : 0);

        if (jpNum < 1 || jpNum > 7) {
            warnings.push(`小節 ${measureNo} 發現無法辨識的音符 token：${JSON.stringify(tok)}`);
            continue;
        }

        let acc = tok.accidentalStr ?? "";
        if (acc !== "#" && acc !== "b") {
            acc = parsedDisp.accidental;
        } else if (acc === "" && parsedDisp.accidental) {
            acc = parsedDisp.accidental;
        }

        const relOct = typeof tok.octave === "number" ? tok.octave - 4 : parsedDisp.relOctave;
        if (parsedDisp.relOctave !== relOct && parsedDisp.relOctave !== 0) {
            warnings.push(
                `小節 ${measureNo} 音符 "${tok.displayStr}" 的 displayStr 八度(${parsedDisp.relOctave}) 與 octave(${tok.octave}) 不一致，已採用 midiNote/octave`
            );
        }

        let midiNote;
        if (typeof tok.midiNote === "number") {
            midiNote = Math.round(tok.midiNote);
        } else {
            const keySemi = KEY_TO_SEMI[key] ?? 0;
            const accShift = acc === "#" ? 1 : (acc === "b" ? -1 : 0);
            midiNote = 60 + keySemi + relOct * 12 + (DEGREE_SEMI[jpNum] ?? 0) + accShift;
            warnings.push(`小節 ${measureNo} 音符 "${tok.displayStr}" 缺少 midiNote，已由 key=${key} 推算為 ${midiNote}`);
        }

        const hasDur = typeof tok.durationBeats === "number";
        const dur = hasDur ? tok.durationBeats : slotBeat;
        const ev = {
            type: "note",
            jianpu: jpNum,
            octave: relOct,
            accidental: acc,
            display: formatAINoteDisplay(jpNum, relOct, acc),
            noteName: midiToScientific(midiNote, acc),
            midiNote,
            durationBeats: round4(dur),
            startBeat: 0,
            _hasExplicitDur: hasDur,
        };
        for (const optk of ["tab", "leadTab", "lyric", "lyric2", "tieFromPrev"]) {
            if (optk in tok) ev[optk] = tok[optk];
        }
        currentEvents.push(ev);
    }
    flushMeasure();

    if (!hasExplicitDurations && !ext?.rhythmExact) {
        warnings.push("來源 GuitarScore 未含細分時值，已依「音符 + 延長線(-)」換算（1 格 = 1 拍）；建議匯入後微調拍號與時值。");
    }

    const extMeta = ext?.meta || {};
    let sections = [];
    if (Array.isArray(ext?.sections) && ext.sections.length > 0) {
        let cursorM = 0;
        for (const sDef of ext.sections) {
            sections.push({
                id: sDef.id,
                label: sDef.label,
                measures: measures.slice(cursorM, cursorM + sDef.measureCount),
            });
            cursorM += sDef.measureCount;
        }
        if (cursorM < measures.length) {
            sections.push({ id: "extra", label: "Extra", measures: measures.slice(cursorM) });
        }
    } else {
        sections = [{ id: "main", label: "Main（由 GuitarScore 轉入）", measures }];
    }

    const guessedTitle = options.title
        || extMeta.title
        || options.fileName?.replace(/\.json$/i, "")
        || (raw?.title && raw.title !== "GuitarScore" ? raw.title : "Untitled (GuitarScore)");

    const meta = {
        title: guessedTitle,
        key,
        tempo,
        defaultTimeSignature: extMeta.defaultTimeSignature || measures[0]?.timeSignature || "4/4",
        guitarScaleMixer: gsmMeta,
    };
    for (const mk of ["artist", "relativeMinor", "originalKey", "originalMinor", "capoForOriginal", "pitchStandard", "tuning", "sources", "correctionsApplied"]) {
        if (mk in extMeta) meta[mk] = extMeta[mk];
    }

    const song = {
        schemaVersion: "ainote-song-v1",
        meta,
        chordLibrary: ext?.chordLibrary || {},
        roadmap: ext?.roadmap || [{ sectionId: sections[0]?.id || "main", lyricVariant: 1 }],
        sections,
    };
    if (ext?.abcReference) song.abcReference = ext.abcReference;

    return { song, warnings };
}

/** AINote (ainote-song-v1) -> GuitarScaleMixer (GuitarScore JSON) */
export function ainoteToGuitarScore(song, options = {}) {
    const rhythmMode = options.rhythmMode || "slot-compact"; // 'slot-compact' | 'grid-16th'
    const includeExtended = options.includeExtended !== false;

    const meta = song?.meta || {};
    const gsmPrev = meta.guitarScaleMixer || {};
    const key = meta.key || "C";
    const scaleType = gsmPrev.scaleType || "Major";
    const tempo = Number(meta.tempo) || 120;
    const startString = gsmPrev.startString ?? 4;
    const octaveOffset = gsmPrev.octaveOffset ?? -1;

    const notesOut = [];
    const textTokens = [];
    const extMeasures = [];
    const extSections = [];
    let noteIndex = 0;

    const pushSeparator = () => {
        notesOut.push({ isSeparator: true, jianpu: "|", displayStr: "|" });
        textTokens.push("|");
    };

    for (const sec of song?.sections || []) {
        extSections.push({ id: sec.id, label: sec.label, measureCount: (sec.measures || []).length });
        for (const m of sec.measures || []) {
            pushSeparator();
            const chordByBeat = new Map();
            for (const ch of m.chords || []) {
                chordByBeat.set(round4(Number(ch.atBeat)), ch.symbol);
            }
            const em = {
                measure: m.measure,
                timeSignature: m.timeSignature,
                chords: m.chords || [],
            };
            for (const fk of ["repeatStart", "repeatEnd", "dalSegnoMark", "expression", "fermata", "note", "lyricsLine1", "lyricsLine2"]) {
                if (fk in m) em[fk] = m[fk];
            }
            extMeasures.push(em);

            for (const ev of m.events || []) {
                const dur = Number(ev.durationBeats ?? 1);
                const sb = round4(Number(ev.startBeat ?? 0));
                const chordHere = chordByBeat.get(sb);

                if (ev.type === "rest") {
                    const slots = rhythmMode === "grid-16th"
                        ? Math.max(1, Math.round(dur * 4))
                        : (dur >= 1.5 ? Math.max(1, Math.round(dur)) : 1);
                    for (let i = 0; i < slots; i += 1) {
                        const tok = {
                            jianpu: "0",
                            displayStr: "0",
                            isRest: true,
                            noteName: "Rest",
                            octave: 4,
                            index: noteIndex,
                        };
                        if (includeExtended && i === 0) {
                            tok.durationBeats = round4(dur);
                            tok.startBeat = sb;
                            if (chordHere) tok.chord = chordHere;
                        } else if (includeExtended && i > 0) {
                            tok.isPaddingRest = true;
                        }
                        notesOut.push(tok);
                        textTokens.push("0");
                    }
                    continue;
                }

                const jp = Number(ev.jianpu);
                const relOct = Number(ev.octave ?? 0);
                const gsmOct = 4 + relOct;
                const acc = ev.accidental || "";
                const midi = Number(ev.midiNote);
                const disp = formatGuitarScoreDisplay(jp, gsmOct, acc);

                const noteTok = {
                    noteName: midiToPitchClass(midi, acc),
                    octave: gsmOct,
                    midiNote: midi,
                    jianpu: jp,
                    accidentalStr: acc,
                    index: noteIndex,
                    displayStr: disp,
                    isNote: true,
                };
                if (includeExtended) {
                    noteTok.durationBeats = round4(dur);
                    noteTok.startBeat = sb;
                    if (chordHere) noteTok.chord = chordHere;
                    for (const optk of ["tab", "leadTab", "lyric", "lyric2", "tieFromPrev"]) {
                        if (optk in ev) noteTok[optk] = ev[optk];
                    }
                }
                notesOut.push(noteTok);
                textTokens.push(disp);
                noteIndex += 1;

                const extCount = rhythmMode === "grid-16th"
                    ? Math.max(0, Math.round(dur * 4) - 1)
                    : (dur >= 1.5 ? Math.max(0, Math.round(dur) - 1) : 0);

                for (let i = 0; i < extCount; i += 1) {
                    notesOut.push({
                        jianpu: "-",
                        displayStr: "-",
                        isExtension: true,
                        noteName: "-",
                        octave: gsmOct,
                        index: 0,
                        midiNote: null,
                        accidentalStr: "",
                    });
                    textTokens.push("-");
                }
            }
        }
    }
    pushSeparator();

    const data = {
        text: textTokens.join(" "),
        notes: notesOut,
        key,
        scaleType,
        tempo,
        startString,
        octaveOffset,
        youtubeUrl: gsmPrev.youtubeUrl ?? "",
        showYoutube: gsmPrev.showYoutube ?? false,
        youtubeLayout: gsmPrev.youtubeLayout ?? { x: 50, y: 50, width: 320, height: 180 },
        viewMode: gsmPrev.viewMode ?? "both",
    };
    if (rhythmMode === "grid-16th") {
        data.ticksPerBeat = 4;
    }
    if (includeExtended) {
        const cleanMeta = { ...meta };
        delete cleanMeta.guitarScaleMixer;
        data.ainoteExtension = {
            schemaVersion: "ainote-song-v1",
            rhythmExact: rhythmMode === "grid-16th",
            meta: cleanMeta,
            chordLibrary: song.chordLibrary || {},
            roadmap: song.roadmap || [],
            sections: extSections,
            measures: extMeasures,
            ...(song.abcReference ? { abcReference: song.abcReference } : {}),
        };
    }
    return { name: "GuitarScore", data };
}

/**
 * 統一匯入入口：兩個專案共用同一個函式！
 * targetFormat: 'ainote'（給 AINote 用）或 'guitarscore'（給 GuitarScaleMixer 用）
 */
export function parseAndConvertImport(input, targetFormat = "ainote", options = {}) {
    let raw;
    try {
        raw = typeof input === "string" ? JSON.parse(input) : input;
    } catch (err) {
        return {
            ok: false,
            sourceFormat: "unknown",
            errors: [`JSON 解析失敗：${err.message}`],
            warnings: [],
        };
    }

    const sourceFormat = detectScoreFormat(raw);
    if (sourceFormat === "unknown") {
        return {
            ok: false,
            sourceFormat,
            errors: ["無法辨識檔案格式。支援 ainote-song-v1 (.ainote.json) 與 GuitarScore (data.notes[]) JSON。"],
            warnings: [],
        };
    }

    if (sourceFormat === "ainote-song-v1") {
        const { errors, warnings } = validateAINoteSong(raw);
        if (errors.length > 0) {
            return { ok: false, sourceFormat, song: raw, errors, warnings };
        }
        if (targetFormat === "guitarscore") {
            const converted = ainoteToGuitarScore(raw, options);
            if ((options.rhythmMode || "slot-compact") === "slot-compact") {
                warnings.push("以 slot-compact 模式匯出：精準時值與和弦已保存在 data.ainoteExtension 與音符擴充欄位，供新版 ScoreDisplay.jsx 讀取。");
            }
            return { ok: true, sourceFormat, data: converted, song: raw, errors: [], warnings };
        }
        return { ok: true, sourceFormat, data: raw, song: raw, errors: [], warnings };
    }

    // sourceFormat === 'guitar-score'
    const { song, warnings } = guitarScoreToAINote(raw, options);
    const v = validateAINoteSong(song);
    // 舊格式因無固定拍號／細分拍，小節拍數檢查僅列為 warning 而非阻斷錯誤
    const allWarnings = [...warnings, ...v.warnings];
    const criticalErrors = v.errors.filter((e) => !e.includes("拍數總和"));
    for (const e of v.errors) {
        if (e.includes("拍數總和")) allWarnings.push(e);
    }
    if (targetFormat === "guitarscore") {
        return { ok: criticalErrors.length === 0, sourceFormat, data: raw, song, errors: criticalErrors, warnings: allWarnings };
    }
    return { ok: criticalErrors.length === 0, sourceFormat, data: song, song, errors: criticalErrors, warnings: allWarnings };
}

/** 產出預覽摘要卡片需要的統計資訊 */
export function summarizeSong(song) {
    const measures = (song?.sections || []).flatMap((s) => s.measures || []);
    const events = measures.flatMap((m) => m.events || []);
    const noteCount = events.filter((e) => e.type === "note").length;
    const meterChanges = [...new Set(measures.map((m) => m.timeSignature).filter(Boolean))];
    const chordCount = Object.keys(song?.chordLibrary || {}).length;
    const hasYoutube = Boolean(song?.meta?.guitarScaleMixer?.youtubeUrl);
    return {
        title: song?.meta?.title || "Untitled",
        artist: song?.meta?.artist || "",
        key: song?.meta?.key || "C",
        relativeMinor: song?.meta?.relativeMinor || "",
        tempo: song?.meta?.tempo || 0,
        sectionCount: (song?.sections || []).length,
        measureCount: measures.length,
        noteCount,
        chordCount,
        meterChanges,
        hasYoutube,
    };
}
