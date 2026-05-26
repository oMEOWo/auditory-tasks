(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);

  const AUDIO_FILES = {
    left: "audio/left.wav",
    right: "audio/right.wav",
    one: "audio/one.wav",
    two: "audio/two.wav",
    three: "audio/three.wav",
    four: "audio/four.wav"
  };

  const LABELS = {
    left: "左",
    right: "右",
    one: "一",
    two: "二",
    three: "三",
    four: "四"
  };

  const NBACK_STIMS = ["one", "two", "three", "four"];
  const ISI_MIN_MS = 1500;
  const ISI_MAX_MS = 2500;

  const state = {
    sessionId: makeSessionId(),
    pageLoadWallTime: new Date().toISOString(),
    perfStart: performance.now(),
    audioCtx: null,
    audioBuffers: {},
    audioMode: "",
    audioReady: false,
    running: false,
    abortRequested: false,
    blockOrder: 0,
    currentBlock: null,
    currentTrial: null,
    responseWaiter: null,
    trialPhase: "idle",
    trials: [],
    blocks: [],
    events: [],
    activeMediaElements: []
  };

  document.addEventListener("DOMContentLoaded", init);

  function init() {
    $("subjectId").value = defaultSubjectId();
    $("sessionIdLabel").textContent = state.sessionId;
    bindControls();
    bindGlobalEvents();
    renderOverview();
    logEvent("page_loaded", environmentInfo());
  }

  function bindControls() {
    $("initAudioButton").addEventListener("click", initAudio);
    $("testAudioButton").addEventListener("click", testAudio);
    $("exportButton").addEventListener("click", exportExcel);
    $("clearDataButton").addEventListener("click", clearData);
    $("abortButton").addEventListener("click", abortCurrentTask);
    bindResponseButton("responseLeftButton", "left");
    bindResponseButton("responseRightButton", "right");

    $("startConflictCongruentPractice").addEventListener("click", () => {
      const count = numberOrDefault($("conflictPracticeTrials").value, 12);
      startTask(makeConflictBlock("practice", count, "congruent"));
    });
    $("startConflictIncongruentPractice").addEventListener("click", () => {
      const count = numberOrDefault($("conflictPracticeTrials").value, 12);
      startTask(makeConflictBlock("practice", count, "incongruent"));
    });
    $("startConflictFormal").addEventListener("click", () => {
      const perCondition = numberOrDefault($("conflictTrialsPerCondition").value, 32);
      startTask(makeConflictBlock("formal", perCondition * 2));
    });
    $("start0BackPractice").addEventListener("click", () => {
      const count = numberOrDefault($("nbackPracticeTrials").value, 12);
      startTask(makeNbackBlock("practice", 0, count));
    });
    $("start0BackFormal").addEventListener("click", () => {
      const count = numberOrDefault($("nbackTrials").value, 30);
      startTask(makeNbackBlock("formal", 0, count));
    });
    $("start1BackPractice").addEventListener("click", () => {
      const count = numberOrDefault($("nbackPracticeTrials").value, 12);
      startTask(makeNbackBlock("practice", 1, count));
    });
    $("start1BackFormal").addEventListener("click", () => {
      const count = numberOrDefault($("nbackTrials").value, 30);
      startTask(makeNbackBlock("formal", 1, count));
    });
    $("start2BackPractice").addEventListener("click", () => {
      const count = numberOrDefault($("nbackPracticeTrials").value, 12);
      startTask(makeNbackBlock("practice", 2, count));
    });
    $("start2BackFormal").addEventListener("click", () => {
      const count = numberOrDefault($("nbackTrials").value, 30);
      startTask(makeNbackBlock("formal", 2, count));
    });
  }

  function bindGlobalEvents() {
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("keyup", (event) => {
      if (state.running) logEvent("keyup", keyPayload(event));
    }, true);
    document.addEventListener("visibilitychange", () => {
      logEvent("visibilitychange", { visibilityState: document.visibilityState });
    });
    window.addEventListener("focus", () => logEvent("window_focus", {}));
    window.addEventListener("blur", () => logEvent("window_blur", {}));
    window.addEventListener("resize", () => {
      logEvent("resize", {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        devicePixelRatio: window.devicePixelRatio || ""
      });
    });
  }

  async function initAudio() {
    try {
      if (!state.audioCtx) {
        state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      }
      await state.audioCtx.resume();

      const entries = Object.entries(AUDIO_FILES);
      if (window.EMBEDDED_AUDIO_WAV) {
        const decoded = await Promise.all(entries.map(async ([id]) => {
          const base64 = window.EMBEDDED_AUDIO_WAV[id];
          if (!base64) throw new Error(`缺少内嵌音频：${id}`);
          const buffer = await state.audioCtx.decodeAudioData(base64ToArrayBuffer(base64));
          return [id, buffer];
        }));
        state.audioBuffers = Object.fromEntries(decoded);
        state.audioMode = "embedded-buffer";
      } else {
        const decoded = await Promise.all(entries.map(async ([id, url]) => {
          const response = await fetch(url, { cache: "no-store" });
          if (!response.ok) throw new Error(`${url}: ${response.status}`);
          const arrayBuffer = await response.arrayBuffer();
          const buffer = await state.audioCtx.decodeAudioData(arrayBuffer);
          return [id, buffer];
        }));
        state.audioBuffers = Object.fromEntries(decoded);
        state.audioMode = "buffer";
      }

      state.audioReady = true;
      setStatus("audioStatus", `音频就绪 ${state.audioMode}`, "good");
      $("testAudioButton").disabled = false;
      logEvent("audio_initialized", {
        audioMode: state.audioMode,
        sampleRate: state.audioCtx.sampleRate,
        baseLatency: roundNumber(state.audioCtx.baseLatency, 6),
        outputLatency: roundNumber(state.audioCtx.outputLatency, 6)
      });
    } catch (error) {
      state.audioReady = false;
      setStatus("audioStatus", "音频初始化失败", "bad");
      logEvent("audio_init_failed", { message: error.message });
      alert(`音频初始化失败：${error.message}`);
    }
  }

  async function testAudio() {
    if (!state.audioReady) return;
    await ensureAudioRunning();
    playStimulus("left", -1, currentSettings().volume);
    window.setTimeout(() => playStimulus("right", 1, currentSettings().volume), 550);
    logEvent("audio_test_played", {});
  }

  function makeConflictBlock(phase, trialCount, fixedCondition = "") {
    const blockId = nextBlockId();
    const conditionLabel = fixedCondition === "congruent" ? "一致" : fixedCondition === "incongruent" ? "不一致" : "";
    return {
      blockId,
      blockOrder: state.blockOrder,
      task: "conflict",
      taskLabel: conditionLabel ? `方向冲突-${conditionLabel}` : "方向冲突",
      phase,
      nLevel: "",
      trials: buildConflictTrials(blockId, phase, trialCount, fixedCondition)
    };
  }

  function buildConflictTrials(blockId, phase, trialCount, fixedCondition = "") {
    const count = Math.max(2, trialCount);
    const conditions = [];
    if (fixedCondition) {
      while (conditions.length < count) conditions.push(fixedCondition);
    } else {
      for (let i = 0; i < Math.floor(count / 2); i++) conditions.push("congruent");
      while (conditions.length < count) conditions.push("incongruent");
    }

    return shuffle(conditions).map((condition, index) => {
      const sourceSide = randomChoice(["Left", "Right"]);
      const semanticSide = condition === "congruent" ? sourceSide : oppositeSide(sourceSide);
      const stimulusId = semanticSide === "Left" ? "left" : "right";
      return {
        trialId: `${blockId}_T${pad(index + 1, 3)}`,
        task: "conflict",
        phase,
        trialIndex: index + 1,
        condition,
        nLevel: "",
        stimulusId,
        stimulusLabel: LABELS[stimulusId],
        semanticWord: semanticSide === "Left" ? "左" : "右",
        semanticSide,
        sourceSide,
        pan: sourceSide === "Left" ? -1 : 1,
        nbackTarget: "",
        correctResponse: sourceSide,
        isiMs: randomInt(ISI_MIN_MS, ISI_MAX_MS)
      };
    });
  }

  function makeNbackBlock(phase, nLevel, trialCount) {
    const blockId = nextBlockId();
    return {
      blockId,
      blockOrder: state.blockOrder,
      task: "nback",
      taskLabel: `${nLevel}-back`,
      phase,
      nLevel,
      trials: buildNbackTrials(blockId, phase, nLevel, trialCount)
    };
  }

  function buildNbackTrials(blockId, phase, nLevel, trialCount) {
    const count = Math.max(6, trialCount);
    const trials = [];
    for (let index = 0; index < count; index++) {
      let stimulusId;
      let isTarget = false;

      if (nLevel === 0) {
        isTarget = Math.random() < 0.3;
        stimulusId = isTarget ? "one" : randomChoice(["two", "three", "four"]);
      } else if (index < nLevel) {
        stimulusId = randomChoice(NBACK_STIMS);
      } else {
        isTarget = Math.random() < 0.3;
        if (isTarget) {
          stimulusId = trials[index - nLevel].stimulusId;
        } else {
          const forbidden = trials[index - nLevel].stimulusId;
          stimulusId = randomChoice(NBACK_STIMS.filter((item) => item !== forbidden));
        }
      }

      trials.push({
        trialId: `${blockId}_T${pad(index + 1, 3)}`,
        task: "nback",
        phase,
        trialIndex: index + 1,
        condition: `${nLevel}-back`,
        nLevel,
        stimulusId,
        stimulusLabel: LABELS[stimulusId],
        semanticWord: "",
        semanticSide: "",
        sourceSide: "Center",
        pan: 0,
        nbackTarget: isTarget ? "Target" : "NonTarget",
        correctResponse: isTarget ? "Yes" : "No",
        isiMs: randomInt(ISI_MIN_MS, ISI_MAX_MS)
      });
    }
    return trials;
  }

  async function startTask(block) {
    if (state.running) return;
    if (!state.audioReady) {
      alert("请先点击“初始化音频”。");
      return;
    }
    await ensureAudioRunning();

    state.running = true;
    state.abortRequested = false;
    state.currentBlock = block;
    block.startedAtPerfTime = performance.now();
    block.startedAtWallTime = new Date().toISOString();
    block.status = "Running";

    setControlsDisabled(true);
    $("taskView").hidden = false;
    $("blockLabel").textContent = `${block.blockId} · ${block.taskLabel} · ${block.phase === "practice" ? "练习" : "正式"}`;
    $("responseMap").textContent = block.task === "conflict"
      ? "F / 左箭头 = 左耳；J / 右箭头 = 右耳"
      : "F / 左箭头 = 否；J / 右箭头 / 空格 = 是";
    configureResponseButtons(block);
    setResponseButtonsEnabled(false);
    logEvent("block_started", blockSummary(block));

    await countdown(3);

    let completed = 0;
    for (const trial of block.trials) {
      if (state.abortRequested) break;
      completed += 1;
      $("taskProgress").textContent = `${completed} / ${block.trials.length}`;
      await runTrial(block, trial);
    }

    block.endedAtPerfTime = performance.now();
    block.endedAtWallTime = new Date().toISOString();
    block.durationMs = roundNumber(block.endedAtPerfTime - block.startedAtPerfTime, 3);
    block.completedTrials = completed;
    block.status = state.abortRequested ? "Aborted" : "Complete";
    state.blocks.push(makeBlockRecord(block));

    state.running = false;
    state.currentBlock = null;
    state.currentTrial = null;
    state.responseWaiter = null;
    state.trialPhase = "idle";
    setResponseButtonsEnabled(false);
    $("taskView").hidden = true;
    $("lastRunLabel").textContent = `${block.blockId} ${block.status === "Complete" ? "完成" : "已终止"}`;
    setControlsDisabled(false);
    renderOverview();
    logEvent("block_ended", state.blocks[state.blocks.length - 1]);
  }

  async function runTrial(block, template) {
    const settings = currentSettings();
    const trialStart = performance.now();
    const trial = {
      ...template,
      sessionId: state.sessionId,
      subjectId: $("subjectId").value.trim(),
      blockId: block.blockId,
      blockOrder: block.blockOrder,
      blockTask: block.task,
      blockPhase: block.phase,
      responseWindowMs: settings.responseWindow,
      minRtMs: settings.minRt,
      volume: settings.volume,
      trialStartPerfTime: roundNumber(trialStart, 3),
      trialStartWallTime: new Date().toISOString(),
      focusAtStart: document.hasFocus() ? "Focused" : "Blurred",
      visibilityAtStart: document.visibilityState,
      anticipatoryKeyCount: 0
    };
    state.currentTrial = trial;

    state.trialPhase = "isi";
    setResponseButtonsEnabled(false);
    $("fixation").classList.remove("pulse");
    $("taskMessage").textContent = block.phase === "practice" ? "练习：请准备" : "请注视中央十字";
    await sleepAbortable(trial.isiMs);
    if (state.abortRequested) return;

    state.trialPhase = "response_window";
    const audioInfo = playStimulus(trial.stimulusId, trial.pan, settings.volume);
    const onsetPerf = performance.now();
    $("fixation").classList.add("pulse");
    $("taskMessage").textContent = "请反应";
    setResponseButtonsEnabled(true);

    const response = await waitForResponse(onsetPerf, settings.responseWindow);
    const trialEnd = performance.now();
    setResponseButtonsEnabled(false);
    $("fixation").classList.remove("pulse");

    const evaluation = evaluateResponse(trial, response, settings);
    const row = {
      ...trial,
      stimulusOnsetPerfTime: roundNumber(onsetPerf, 3),
      stimulusOnsetWallTime: new Date().toISOString(),
      audioMode: state.audioMode,
      audioContextCurrentTime: roundNumber(audioInfo.audioContextTime, 6),
      audioBaseLatency: roundNumber(audioInfo.baseLatency, 6),
      audioOutputLatency: roundNumber(audioInfo.outputLatency, 6),
      responsePerfTime: response ? roundNumber(response.perfTime, 3) : "",
      responseWallTime: response ? response.wallTime : "",
      responseKey: response ? response.key : "",
      responseCode: response ? response.code : "",
      responseInputMethod: response ? response.inputMethod : "",
      responseButtonLabel: response ? response.buttonLabel : "",
      mappedResponse: response ? response.mappedResponse : "",
      rtMs: response ? roundNumber(response.rtMs, 3) : "",
      trialEndPerfTime: roundNumber(trialEnd, 3),
      trialEndWallTime: new Date().toISOString(),
      trialDurationMs: roundNumber(trialEnd - trialStart, 3),
      focusAtEnd: document.hasFocus() ? "Focused" : "Blurred",
      visibilityAtEnd: document.visibilityState,
      ...evaluation
    };

    state.trials.push(row);
    logEvent("trial_completed", {
      trialId: row.trialId,
      blockId: row.blockId,
      task: row.task,
      condition: row.condition,
      rtMs: row.rtMs,
      analysisCorrect: row.analysisCorrect,
      outcome: row.outcome
    });

    if (block.phase === "practice") {
      $("taskMessage").textContent = row.analysisCorrect ? "正确" : "错误或超时";
      await sleepAbortable(350);
    } else {
      $("taskMessage").textContent = "";
      await sleepAbortable(120);
    }

    state.currentTrial = null;
    state.trialPhase = "idle";
    renderOverview();
  }

  function playStimulus(stimulusId, pan, volume) {
    const ctx = state.audioCtx;
    const source = ctx.createBufferSource();
    source.buffer = state.audioBuffers[stimulusId];
    const gain = ctx.createGain();
    gain.gain.value = volume;
    source.connect(gain);
    let lastNode = gain;
    if (ctx.createStereoPanner) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      gain.connect(panner);
      lastNode = panner;
    }
    lastNode.connect(ctx.destination);
    source.addEventListener("ended", () => {
      safeDisconnect(source);
      safeDisconnect(gain);
      if (lastNode !== gain) safeDisconnect(lastNode);
    }, { once: true });
    source.start();
    return audioTimingInfo();
  }

  function audioTimingInfo() {
    return {
      audioContextTime: state.audioCtx.currentTime,
      baseLatency: state.audioCtx.baseLatency || "",
      outputLatency: state.audioCtx.outputLatency || ""
    };
  }

  async function ensureAudioRunning() {
    if (state.audioCtx && state.audioCtx.state !== "running") {
      await state.audioCtx.resume();
    }
  }

  function base64ToArrayBuffer(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  function waitForResponse(onsetPerf, responseWindowMs) {
    return new Promise((resolve) => {
      const timeoutId = window.setTimeout(() => {
        if (state.responseWaiter) {
          state.responseWaiter = null;
          resolve(null);
        }
      }, responseWindowMs);

      state.responseWaiter = {
        onsetPerf,
        resolve: (response) => {
          window.clearTimeout(timeoutId);
          state.responseWaiter = null;
          resolve(response);
        }
      };
    });
  }

  function handleKeyDown(event) {
    if (isEditable(event.target)) return;
    if (state.running) logEvent("keydown", keyPayload(event));
    if (!state.running) return;

    const mappedResponse = mapKey(event, state.currentBlock ? state.currentBlock.task : "");
    if (!mappedResponse) return;
    event.preventDefault();

    submitMappedResponse(mappedResponse, {
      key: event.key,
      code: event.code,
      inputMethod: "keyboard",
      buttonLabel: ""
    });
  }

  function handleButtonResponse(event, buttonSide) {
    event.preventDefault();
    if (!state.running || !state.currentBlock) return;

    const button = buttonSide === "left" ? $("responseLeftButton") : $("responseRightButton");
    if (button.disabled) return;

    const mappedResponse = button.dataset.response || "";
    if (!mappedResponse) return;
    logEvent("response_button", {
      mappedResponse,
      buttonLabel: button.textContent,
      buttonSide
    });
    submitMappedResponse(mappedResponse, {
      key: "",
      code: "",
      inputMethod: "button",
      buttonLabel: button.textContent
    });
  }

  function bindResponseButton(id, side) {
    const button = $(id);
    if (window.PointerEvent) {
      button.addEventListener("pointerdown", (event) => handleButtonResponse(event, side));
    } else {
      button.addEventListener("touchstart", (event) => handleButtonResponse(event, side), { passive: false });
      button.addEventListener("click", (event) => handleButtonResponse(event, side));
    }
  }

  function submitMappedResponse(mappedResponse, detail) {
    if (state.responseWaiter) {
      const perfTime = performance.now();
      state.responseWaiter.resolve({
        key: detail.key,
        code: detail.code,
        inputMethod: detail.inputMethod,
        buttonLabel: detail.buttonLabel,
        mappedResponse,
        perfTime,
        wallTime: new Date().toISOString(),
        rtMs: perfTime - state.responseWaiter.onsetPerf
      });
    } else if (state.currentTrial && state.trialPhase === "isi") {
      state.currentTrial.anticipatoryKeyCount += 1;
    }
  }

  function configureResponseButtons(block) {
    if (block.task === "conflict") {
      setResponseButton($("responseLeftButton"), "左耳", "Left");
      setResponseButton($("responseRightButton"), "右耳", "Right");
    } else {
      setResponseButton($("responseLeftButton"), "否", "No");
      setResponseButton($("responseRightButton"), "是", "Yes");
    }
  }

  function setResponseButton(button, label, response) {
    button.textContent = label;
    button.dataset.response = response;
  }

  function setResponseButtonsEnabled(enabled) {
    $("responseLeftButton").disabled = !enabled;
    $("responseRightButton").disabled = !enabled;
  }

  function mapKey(event, task) {
    if (task === "conflict") {
      if (event.code === "KeyF" || event.code === "ArrowLeft" || event.key === "f" || event.key === "F") return "Left";
      if (event.code === "KeyJ" || event.code === "ArrowRight" || event.key === "j" || event.key === "J") return "Right";
    }
    if (task === "nback") {
      if (event.code === "KeyF" || event.code === "ArrowLeft" || event.key === "f" || event.key === "F") return "No";
      if (event.code === "KeyJ" || event.code === "ArrowRight" || event.code === "Space" || event.key === "j" || event.key === "J" || event.key === " ") return "Yes";
    }
    return "";
  }

  function evaluateResponse(trial, response, settings) {
    const responded = Boolean(response);
    const rtMs = responded ? response.rtMs : null;
    const tooFast = responded && rtMs < settings.minRt;
    const rawCorrect = responded && response.mappedResponse === trial.correctResponse;
    const analysisCorrect = rawCorrect && !tooFast;
    const validRt = analysisCorrect && rtMs >= settings.minRt && rtMs <= settings.responseWindow;
    let outcome = "Correct";
    if (!responded) outcome = "NoResponse";
    else if (tooFast) outcome = "TooFast";
    else if (!rawCorrect) outcome = "Incorrect";

    return {
      responded: responded ? 1 : 0,
      noResponse: responded ? 0 : 1,
      tooFast: tooFast ? 1 : 0,
      rawCorrect: rawCorrect ? 1 : 0,
      analysisCorrect: analysisCorrect ? 1 : 0,
      validRt: validRt ? 1 : 0,
      accuracyScore: analysisCorrect ? 1 : 0,
      outcome
    };
  }

  async function countdown(seconds) {
    for (let i = seconds; i >= 1; i--) {
      if (state.abortRequested) return;
      $("taskMessage").textContent = `${i}`;
      $("taskProgress").textContent = `0 / ${state.currentBlock.trials.length}`;
      await sleepAbortable(1000);
    }
  }

  function abortCurrentTask() {
    if (!state.running) return;
    state.abortRequested = true;
    logEvent("block_abort_requested", blockSummary(state.currentBlock));
  }

  function clearData() {
    if (state.running) return;
    const ok = window.confirm("确认清空本次已采集数据？");
    if (!ok) return;
    state.trials = [];
    state.blocks = [];
    state.events = [];
    state.blockOrder = 0;
    logEvent("data_cleared", {});
    renderOverview();
  }

  function exportExcel() {
    const subjectId = $("subjectId").value.trim();
    const sheets = [
      { name: "README", rows: readmeRows() },
      { name: "SessionInfo", rows: [sessionInfo()] },
      { name: "TaskConfig", rows: [currentSettings()] },
      { name: "Blocks", rows: state.blocks },
      { name: "Trials", rows: state.trials },
      { name: "NbackTrainingSummary", rows: nbackTrainingSummaryRows() },
      { name: "DerivedMetrics", rows: derivedMetrics() },
      { name: "RawEvents", rows: state.events }
    ];
    const xml = makeExcelXml(sheets);
    const blob = new Blob([xml], { type: "application/vnd.ms-excel;charset=utf-8" });
    const filename = `auditory_tasks_${sanitizeFilePart(subjectId || "unknown")}_${fileTimestamp()}.xls`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    logEvent("excel_exported", { filename });
  }

  function derivedMetrics() {
    const rows = [];
    const formal = state.trials.filter((trial) => trial.phase === "formal");

    for (const condition of ["congruent", "incongruent"]) {
      const trials = formal.filter((trial) => trial.task === "conflict" && trial.condition === condition);
      if (trials.length) rows.push(metricRow("ConflictCondition", condition, "", trials));
    }
    const congruent = formal.filter((trial) => trial.task === "conflict" && trial.condition === "congruent");
    const incongruent = formal.filter((trial) => trial.task === "conflict" && trial.condition === "incongruent");
    if (congruent.length && incongruent.length) {
      rows.push({
        sessionId: state.sessionId,
        subjectId: $("subjectId").value.trim(),
        metricType: "ConflictCost",
        condition: "incongruent_minus_congruent",
        nLevel: "",
        meanRtMs: "",
        medianRtMs: "",
        sdRtMs: "",
        accuracy: "",
        validRtCount: "",
        trialCount: "",
        rtCostMs: diffOrBlank(meanValidRt(incongruent), meanValidRt(congruent), 3),
        accuracyCost: diffOrBlank(meanAccuracy(congruent), meanAccuracy(incongruent), 4)
      });
    }

    for (const nLevel of [0, 1, 2]) {
      const trials = formal.filter((trial) => trial.task === "nback" && Number(trial.nLevel) === nLevel);
      if (trials.length) rows.push(metricRow("NbackCondition", `${nLevel}-back`, nLevel, trials));
    }
    const zeroBack = formal.filter((trial) => trial.task === "nback" && Number(trial.nLevel) === 0);
    const oneBack = formal.filter((trial) => trial.task === "nback" && Number(trial.nLevel) === 1);
    const twoBack = formal.filter((trial) => trial.task === "nback" && Number(trial.nLevel) === 2);
    if (zeroBack.length && oneBack.length) {
      rows.push(nbackCostRow("1back_minus_0back", oneBack, zeroBack));
    }
    if (zeroBack.length && twoBack.length) {
      rows.push(nbackCostRow("2back_minus_0back", twoBack, zeroBack));
    }
    return rows;
  }

  function nbackCostRow(condition, highLoadTrials, lowLoadTrials) {
    return {
      sessionId: state.sessionId,
      subjectId: $("subjectId").value.trim(),
      metricType: "NbackCost",
      condition,
      nLevel: "",
      meanRtMs: "",
      medianRtMs: "",
      sdRtMs: "",
      accuracy: "",
      validRtCount: "",
      trialCount: "",
      rtCostMs: diffOrBlank(meanValidRt(highLoadTrials), meanValidRt(lowLoadTrials), 3),
      accuracyCost: diffOrBlank(meanAccuracy(lowLoadTrials), meanAccuracy(highLoadTrials), 4)
    };
  }

  function nbackTrainingSummaryRows() {
    const rows = [];
    const nbackBlocks = state.blocks.filter((block) => block.task === "nback");
    for (const block of nbackBlocks) {
      rows.push({
        sessionId: state.sessionId,
        subjectId: $("subjectId").value.trim(),
        summaryScope: "block",
        blockId: block.blockId,
        phase: block.phase,
        nLevel: block.nLevel,
        condition: `${block.nLevel}-back`,
        trialCount: block.completedTrials,
        correctCount: block.correctCount,
        validRtCount: block.validRtCount,
        trainingMeanAccuracy: block.accuracy,
        trainingMeanAccuracyPct: roundNumber(percentOrBlank(block.accuracy), 1),
        trainingMeanRtMs: block.meanRtMs,
        responseMeanRtMs: roundNumber(meanRespondedRt(state.trials.filter((trial) => trial.blockId === block.blockId)), 3),
        medianRtMs: block.medianRtMs,
        sdRtMs: block.sdRtMs
      });
    }

    for (const phase of ["practice", "formal"]) {
      const phaseTrials = state.trials.filter((trial) => trial.task === "nback" && trial.phase === phase);
      if (phaseTrials.length) {
        rows.push(nbackTrainingSummaryRow(`session_${phase}_all`, phase, "all", phaseTrials));
      }
      for (const nLevel of [0, 1, 2]) {
        const trials = phaseTrials.filter((trial) => Number(trial.nLevel) === nLevel);
        if (trials.length) {
          rows.push(nbackTrainingSummaryRow(`session_${phase}_${nLevel}back`, phase, nLevel, trials));
        }
      }
    }

    const allNbackTrials = state.trials.filter((trial) => trial.task === "nback");
    if (allNbackTrials.length) {
      rows.push(nbackTrainingSummaryRow("session_all_nback", "all", "all", allNbackTrials));
    }
    return rows;
  }

  function nbackTrainingSummaryRow(summaryScope, phase, nLevel, trials) {
    const valid = trials.filter((trial) => trial.validRt === 1 && Number.isFinite(trial.rtMs));
    const accuracy = meanAccuracy(trials);
    return {
      sessionId: state.sessionId,
      subjectId: $("subjectId").value.trim(),
      summaryScope,
      blockId: "",
      phase,
      nLevel,
      condition: nLevel === "all" ? "all_nback" : `${nLevel}-back`,
      trialCount: trials.length,
      correctCount: sum(trials.map((trial) => trial.analysisCorrect)),
      validRtCount: valid.length,
      trainingMeanAccuracy: roundNumber(accuracy, 4),
      trainingMeanAccuracyPct: roundNumber(percentOrBlank(accuracy), 1),
      trainingMeanRtMs: roundNumber(mean(valid.map((trial) => trial.rtMs)), 3),
      responseMeanRtMs: roundNumber(meanRespondedRt(trials), 3),
      medianRtMs: roundNumber(median(valid.map((trial) => trial.rtMs)), 3),
      sdRtMs: roundNumber(stdDev(valid.map((trial) => trial.rtMs)), 3)
    };
  }

  function metricRow(metricType, condition, nLevel, trials) {
    const valid = trials.filter((trial) => trial.validRt === 1 && Number.isFinite(trial.rtMs));
    return {
      sessionId: state.sessionId,
      subjectId: $("subjectId").value.trim(),
      metricType,
      condition,
      nLevel,
      meanRtMs: roundNumber(mean(valid.map((trial) => trial.rtMs)), 3),
      medianRtMs: roundNumber(median(valid.map((trial) => trial.rtMs)), 3),
      sdRtMs: roundNumber(stdDev(valid.map((trial) => trial.rtMs)), 3),
      accuracy: roundNumber(meanAccuracy(trials), 4),
      validRtCount: valid.length,
      trialCount: trials.length,
      rtCostMs: "",
      accuracyCost: ""
    };
  }

  function makeBlockRecord(block) {
    const trials = state.trials.filter((trial) => trial.blockId === block.blockId);
    const valid = trials.filter((trial) => trial.validRt === 1 && Number.isFinite(trial.rtMs));
    return {
      sessionId: state.sessionId,
      subjectId: $("subjectId").value.trim(),
      blockId: block.blockId,
      blockOrder: block.blockOrder,
      task: block.task,
      taskLabel: block.taskLabel,
      phase: block.phase,
      nLevel: block.nLevel,
      status: block.status,
      startedAtWallTime: block.startedAtWallTime,
      endedAtWallTime: block.endedAtWallTime,
      durationMs: block.durationMs,
      plannedTrials: block.trials.length,
      completedTrials: block.completedTrials,
      correctCount: sum(trials.map((trial) => trial.analysisCorrect)),
      accuracy: roundNumber(meanAccuracy(trials), 4),
      validRtCount: valid.length,
      meanRtMs: roundNumber(mean(valid.map((trial) => trial.rtMs)), 3),
      medianRtMs: roundNumber(median(valid.map((trial) => trial.rtMs)), 3),
      sdRtMs: roundNumber(stdDev(valid.map((trial) => trial.rtMs)), 3)
    };
  }

  function renderOverview() {
    const formal = state.trials.filter((trial) => trial.phase === "formal");
    const valid = formal.filter((trial) => trial.validRt === 1 && Number.isFinite(trial.rtMs));
    $("dataStatus").textContent = `${state.trials.length} 试次`;
    $("exportButton").disabled = state.trials.length === 0;
    $("metricsGrid").innerHTML = [
      ["总试次", state.trials.length],
      ["正式试次", formal.length],
      ["正式正确率", formatMetric(percentOrBlank(mean(formal.map((trial) => trial.accuracyScore))), "%")],
      ["正式平均 RT", formatMetric(mean(valid.map((trial) => trial.rtMs)), "ms")]
    ].map(([label, value]) => `<div class="metric-box"><strong>${escapeHtml(String(label))}</strong><span>${escapeHtml(String(value))}</span></div>`).join("");

    const rows = state.trials.slice(-12).reverse();
    $("recentTrialsTable").querySelector("tbody").innerHTML = rows.map((trial, index) => {
      const values = [
        state.trials.length - index,
        trial.task === "conflict" ? "方向冲突" : `${trial.nLevel}-back`,
        trial.phase === "practice" ? "练习" : "正式",
        trial.condition,
        trial.stimulusLabel,
        responseLabel(trial.correctResponse),
        responseLabel(trial.mappedResponse),
        trial.responseInputMethod,
        trial.rtMs,
        trial.outcome
      ];
      return `<tr>${values.map((value) => `<td>${escapeHtml(String(value ?? ""))}</td>`).join("")}</tr>`;
    }).join("");
  }

  function setControlsDisabled(disabled) {
    for (const button of document.querySelectorAll("button")) {
      if (button.classList.contains("response-button")) continue;
      if (button.id !== "abortButton") button.disabled = disabled;
    }
    $("abortButton").disabled = !disabled;
  }

  function currentSettings() {
    return {
      sessionId: state.sessionId,
      subjectId: $("subjectId").value.trim(),
      conflictTrialsPerCondition: numberOrDefault($("conflictTrialsPerCondition").value, 32),
      conflictPracticeTrials: numberOrDefault($("conflictPracticeTrials").value, 12),
      nbackTrials: numberOrDefault($("nbackTrials").value, 30),
      nbackPracticeTrials: numberOrDefault($("nbackPracticeTrials").value, 12),
      responseWindow: numberOrDefault($("responseWindow").value, 2500),
      minRt: numberOrDefault($("minRt").value, 200),
      isiMinMs: ISI_MIN_MS,
      isiMaxMs: ISI_MAX_MS,
      volume: clamp(numberOrDefault($("volume").value, 0.8), 0, 1),
      responseKeysConflict: "F/ArrowLeft=Left; J/ArrowRight=Right",
      responseKeysNback: "F/ArrowLeft=No; J/ArrowRight/Space=Yes"
    };
  }

  function sessionInfo() {
    return {
      sessionId: state.sessionId,
      subjectId: $("subjectId").value.trim(),
      pageLoadWallTime: state.pageLoadWallTime,
      exportWallTime: new Date().toISOString(),
      audioReady: state.audioReady ? 1 : 0,
      audioMode: state.audioMode,
      trialRows: state.trials.length,
      blockRows: state.blocks.length,
      eventRows: state.events.length,
      ...environmentInfo()
    };
  }

  function environmentInfo() {
    return {
      userAgent: navigator.userAgent,
      language: navigator.language,
      platform: navigator.platform,
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      timezoneOffsetMin: new Date().getTimezoneOffset(),
      screenWidth: window.screen ? window.screen.width : "",
      screenHeight: window.screen ? window.screen.height : "",
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio || "",
      pageUrl: location.href,
      audioSampleRate: state.audioCtx ? state.audioCtx.sampleRate : "",
      audioBaseLatency: state.audioCtx ? state.audioCtx.baseLatency || "" : "",
      audioOutputLatency: state.audioCtx ? state.audioCtx.outputLatency || "" : ""
    };
  }

  function readmeRows() {
    return [
      { item: "用途", value: "听觉方向冲突任务与 N-back 任务行为数据导出" },
      { item: "Trials", value: "逐试次刺激、条件、反应、RT、正确性、焦点/可见性和音频时序" },
      { item: "Blocks", value: "逐任务区块摘要" },
      { item: "NbackTrainingSummary", value: "N-back 每个区块和本次会话汇总的平均准确率、准确率百分比、正确有效试次平均 RT、全部有效按键平均 RT" },
      { item: "DerivedMetrics", value: "方向冲突成本、0/1/2-back 表现摘要和 N-back 成本" },
      { item: "RawEvents", value: "按键、焦点、可见性、音频初始化和导出事件" },
      { item: "方向冲突按键", value: "F/左箭头=左耳；J/右箭头=右耳" },
      { item: "N-back 按键", value: "F/左箭头=否；J/右箭头/空格=是" }
    ];
  }

  function makeExcelXml(sheets) {
    const open = [
      "<?xml version=\"1.0\"?>",
      "<?mso-application progid=\"Excel.Sheet\"?>",
      "<Workbook xmlns=\"urn:schemas-microsoft-com:office:spreadsheet\"",
      " xmlns:o=\"urn:schemas-microsoft-com:office:office\"",
      " xmlns:x=\"urn:schemas-microsoft-com:office:excel\"",
      " xmlns:ss=\"urn:schemas-microsoft-com:office:spreadsheet\"",
      " xmlns:html=\"http://www.w3.org/TR/REC-html40\">",
      "<Styles><Style ss:ID=\"Header\"><Font ss:Bold=\"1\"/><Interior ss:Color=\"#DFF0F1\" ss:Pattern=\"Solid\"/></Style></Styles>"
    ].join("");
    return `\uFEFF${open}${sheets.map((sheet) => worksheetXml(sheet.name, sheet.rows)).join("")}</Workbook>`;
  }

  function worksheetXml(name, rows) {
    const columns = columnsForRows(rows);
    const header = `<Row>${columns.map((column) => `<Cell ss:StyleID="Header"><Data ss:Type="String">${xmlEscape(column)}</Data></Cell>`).join("")}</Row>`;
    const body = rows.map((row) => `<Row>${columns.map((column) => cellXml(row[column])).join("")}</Row>`).join("");
    return `<Worksheet ss:Name="${xmlEscape(name.slice(0, 31))}"><Table>${header}${body}</Table></Worksheet>`;
  }

  function cellXml(value) {
    if (value === null || value === undefined || value === "") return "<Cell><Data ss:Type=\"String\"></Data></Cell>";
    if (typeof value === "number" && Number.isFinite(value)) return `<Cell><Data ss:Type="Number">${value}</Data></Cell>`;
    return `<Cell><Data ss:Type="String">${xmlEscape(String(value))}</Data></Cell>`;
  }

  function columnsForRows(rows) {
    const columns = [];
    for (const row of rows) {
      for (const key of Object.keys(row)) {
        if (!columns.includes(key)) columns.push(key);
      }
    }
    return columns.length ? columns : ["empty"];
  }

  function logEvent(eventType, payload = {}) {
    state.events.push({
      sessionId: state.sessionId,
      subjectId: $("subjectId") ? $("subjectId").value.trim() : "",
      eventIndex: state.events.length + 1,
      eventType,
      perfTime: roundNumber(performance.now(), 3),
      sessionElapsedMs: roundNumber(performance.now() - state.perfStart, 3),
      wallTime: new Date().toISOString(),
      blockId: state.currentBlock ? state.currentBlock.blockId : "",
      trialId: state.currentTrial ? state.currentTrial.trialId : "",
      trialPhase: state.trialPhase,
      visibilityState: document.visibilityState,
      focused: document.hasFocus() ? 1 : 0,
      ...payload
    });
  }

  function keyPayload(event) {
    return {
      key: event.key,
      code: event.code,
      repeat: event.repeat ? 1 : 0,
      altKey: event.altKey ? 1 : 0,
      ctrlKey: event.ctrlKey ? 1 : 0,
      metaKey: event.metaKey ? 1 : 0,
      shiftKey: event.shiftKey ? 1 : 0,
      mappedResponse: mapKey(event, state.currentBlock ? state.currentBlock.task : "")
    };
  }

  function blockSummary(block) {
    if (!block) return {};
    return {
      blockId: block.blockId,
      blockOrder: block.blockOrder,
      task: block.task,
      phase: block.phase,
      nLevel: block.nLevel,
      plannedTrials: block.trials.length
    };
  }

  function nextBlockId() {
    state.blockOrder += 1;
    return `B${pad(state.blockOrder, 3)}`;
  }

  function sleepAbortable(ms) {
    return new Promise((resolve) => {
      const start = performance.now();
      const tick = () => {
        if (state.abortRequested || performance.now() - start >= ms) {
          resolve();
          return;
        }
        window.setTimeout(tick, 50);
      };
      tick();
    });
  }

  function setStatus(id, text, tone) {
    const el = $(id);
    el.textContent = text;
    el.classList.remove("good", "warn", "bad");
    if (tone) el.classList.add(tone);
  }

  function meanValidRt(trials) {
    return mean(trials.filter((trial) => trial.validRt === 1 && Number.isFinite(trial.rtMs)).map((trial) => trial.rtMs));
  }

  function meanRespondedRt(trials) {
    return mean(trials.filter((trial) => trial.responded === 1 && trial.tooFast !== 1 && Number.isFinite(trial.rtMs)).map((trial) => trial.rtMs));
  }

  function meanAccuracy(trials) {
    return mean(trials.map((trial) => trial.accuracyScore));
  }

  function diffOrBlank(a, b, digits) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return "";
    return roundNumber(a - b, digits);
  }

  function percentOrBlank(value) {
    if (!Number.isFinite(value)) return "";
    return value * 100;
  }

  function mean(values) {
    const nums = values.filter((value) => Number.isFinite(value));
    if (!nums.length) return "";
    return nums.reduce((acc, value) => acc + value, 0) / nums.length;
  }

  function median(values) {
    const nums = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
    if (!nums.length) return "";
    const mid = Math.floor(nums.length / 2);
    return nums.length % 2 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
  }

  function stdDev(values) {
    const nums = values.filter((value) => Number.isFinite(value));
    if (nums.length < 2) return "";
    const m = mean(nums);
    return Math.sqrt(nums.reduce((acc, value) => acc + (value - m) ** 2, 0) / (nums.length - 1));
  }

  function sum(values) {
    return values.reduce((acc, value) => acc + (Number(value) || 0), 0);
  }

  function shuffle(values) {
    const copy = [...values];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function randomChoice(values) {
    return values[Math.floor(Math.random() * values.length)];
  }

  function randomInt(min, max) {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    return Math.floor(Math.random() * (hi - lo + 1)) + lo;
  }

  function oppositeSide(side) {
    return side === "Left" ? "Right" : "Left";
  }

  function numberOrDefault(value, fallback) {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function roundNumber(value, digits = 3) {
    if (!Number.isFinite(value)) return "";
    const factor = 10 ** digits;
    return Math.round(value * factor) / factor;
  }

  function formatMetric(value, unit) {
    if (!Number.isFinite(value)) return "NA";
    return `${roundNumber(value, unit === "%" ? 1 : 0)} ${unit}`;
  }

  function responseLabel(value) {
    if (value === "Left") return "左";
    if (value === "Right") return "右";
    if (value === "Yes") return "是";
    if (value === "No") return "否";
    return value || "";
  }

  function pad(value, length) {
    return String(value).padStart(length, "0");
  }

  function makeSessionId() {
    return `S${fileTimestamp()}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function defaultSubjectId() {
    return `SUB_${fileTimestamp().slice(0, 8)}_${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }

  function fileTimestamp() {
    const date = new Date();
    return [
      date.getFullYear(),
      pad(date.getMonth() + 1, 2),
      pad(date.getDate(), 2),
      "_",
      pad(date.getHours(), 2),
      pad(date.getMinutes(), 2),
      pad(date.getSeconds(), 2)
    ].join("");
  }

  function sanitizeFilePart(value) {
    return String(value).replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 80) || "unknown";
  }

  function safeDisconnect(node) {
    try {
      node.disconnect();
    } catch (_error) {
      // Short media elements may already be disconnected.
    }
  }

  function isEditable(target) {
    if (!target) return false;
    return target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT" || target.isContentEditable;
  }

  function escapeHtml(value) {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function xmlEscape(value) {
    return value
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }
})();
