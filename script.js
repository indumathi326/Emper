(() => {
  "use strict";

  const MIN_TEMP = 600;
  const MAX_TEMP = 1600;
  const CRITICAL_TEMP = 1460;
  const PERFECT_TOLERANCE = 20;
  const GOOD_TOLERANCE = 55;
  const HIGH_SCORE_KEY = "ember_pyrometer_high_score_v1";

  const SHIFTS = [
    { name: "ANNEALING", levelTitle: "ANNEALING HEARTH", minScore: 0, spawnInterval: 2.35, maxEmbers: 5, speedMult: 1.0 },
    { name: "SMELTING", levelTitle: "SMELTING CRUCIBLE", minScore: 1200, spawnInterval: 1.95, maxEmbers: 6, speedMult: 1.18 },
    { name: "CRUCIBLE", levelTitle: "BESSEMER FORGE", minScore: 3000, spawnInterval: 1.6, maxEmbers: 8, speedMult: 1.35 },
    { name: "WHITE-HOT CORE", levelTitle: "WHITE-HOT CORE", minScore: 5500, spawnInterval: 1.3, maxEmbers: 10, speedMult: 1.55 },
  ];

  function clamp(val, min, max) {
    return Math.max(min, Math.min(max, val));
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  /**
   * Maps a temperature in °C (600..1600) to an approximate blackbody glow RGB color.
   */
  function tempToRGB(tempC) {
    const t = clamp((tempC - MIN_TEMP) / (MAX_TEMP - MIN_TEMP), 0, 1);
    const stops = [
      { pos: 0.0, r: 95, g: 12, b: 10 },
      { pos: 0.22, r: 195, g: 34, b: 14 },
      { pos: 0.45, r: 245, g: 92, b: 18 },
      { pos: 0.68, r: 255, g: 170, b: 48 },
      { pos: 0.86, r: 255, g: 228, b: 130 },
      { pos: 1.0, r: 255, g: 250, b: 235 },
    ];

    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i];
      const b = stops[i + 1];
      if (t >= a.pos && t <= b.pos) {
        const localT = (t - a.pos) / (b.pos - a.pos);
        return {
          r: Math.round(lerp(a.r, b.r, localT)),
          g: Math.round(lerp(a.g, b.g, localT)),
          b: Math.round(lerp(a.b, b.b, localT)),
        };
      }
    }
    return { r: 255, g: 250, b: 235 };
  }

  function rgbString(rgb, alpha = 1) {
    return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
  }

  /**
   * Procedural Web Audio API sound effects (no external audio assets required).
   */
  class SoundEngine {
    constructor() {
      this.ctx = null;
      this.muted = false;
    }

    unlock() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
    }

    toggleMute() {
      this.muted = !this.muted;
      return this.muted;
    }

    playTone(freq, duration, type = "sine", volume = 0.12, slideTo = null) {
      if (this.muted || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (slideTo) {
        osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
      }
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + duration);
    }

    playTick() {
      this.playTone(420, 0.03, "triangle", 0.04, 340);
    }

    playPerfect() {
      this.playTone(587.33, 0.14, "sine", 0.13);
      setTimeout(() => this.playTone(880, 0.22, "triangle", 0.12), 55);
    }

    playGood() {
      this.playTone(440, 0.14, "sine", 0.1, 520);
    }

    playMiss() {
      this.playTone(170, 0.2, "sawtooth", 0.09, 95);
    }

    playFlare() {
      this.playTone(130, 0.38, "sawtooth", 0.16, 48);
    }

    playVent() {
      this.playTone(620, 0.35, "sine", 0.12, 180);
    }
  }

  class Ember {
    constructor(width, height, speedMult) {
      const marginX = Math.max(80, width * 0.1);
      const marginTop = 105;
      const marginBottom = 135;

      this.x = lerp(marginX, width - marginX, Math.random());
      this.y = lerp(marginTop, Math.max(marginTop + 60, height - marginBottom), Math.random());

      const angle = Math.random() * Math.PI * 2;
      const speed = lerp(18, 48, Math.random()) * speedMult;
      this.vx = Math.cos(angle) * speed;
      this.vy = Math.sin(angle) * speed;

      this.radius = lerp(24, 36, Math.random());
      this.temp = lerp(680, 1220, Math.random());
      this.heatRate = lerp(14, 34, Math.random()) * speedMult;
      this.pulsePhase = Math.random() * Math.PI * 2;
      this.age = 0;
    }

    update(dt, width, height) {
      this.age += dt;
      this.pulsePhase += dt * 4.2;

      this.x += this.vx * dt;
      this.y += this.vy * dt;

      const padX = this.radius + 26;
      const topBound = 92 + this.radius;
      const bottomBound = height - 125 - this.radius;

      if (this.x < padX) {
        this.x = padX;
        this.vx = Math.abs(this.vx);
      } else if (this.x > width - padX) {
        this.x = width - padX;
        this.vx = -Math.abs(this.vx);
      }

      if (this.y < topBound) {
        this.y = topBound;
        this.vy = Math.abs(this.vy);
      } else if (this.y > bottomBound) {
        this.y = bottomBound;
        this.vy = -Math.abs(this.vy);
      }

      // Embers gradually heat up toward critical flare
      this.temp += this.heatRate * dt;
    }

    draw(ctx, isHovered) {
      const rgb = tempToRGB(this.temp);
      const pulse = 1 + Math.sin(this.pulsePhase) * 0.06;
      const r = this.radius * pulse;
      const criticalRatio = clamp((this.temp - 1280) / (MAX_TEMP - 1280), 0, 1);

      // Outer thermal aura
      const aura = ctx.createRadialGradient(this.x, this.y, r * 0.2, this.x, this.y, r * 2.35);
      aura.addColorStop(0, rgbString(rgb, 0.55));
      aura.addColorStop(0.55, rgbString(rgb, 0.16));
      aura.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(this.x, this.y, r * 2.35, 0, Math.PI * 2);
      ctx.fill();

      // Core ember sphere
      const core = ctx.createRadialGradient(
        this.x - r * 0.22,
        this.y - r * 0.22,
        r * 0.1,
        this.x,
        this.y,
        r
      );
      core.addColorStop(0, "#ffffff");
      core.addColorStop(0.32, rgbString(rgb, 1));
      core.addColorStop(1, rgbString({ r: Math.max(40, rgb.r - 85), g: Math.max(5, rgb.g - 45), b: 5 }, 0.95));

      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(this.x, this.y, r, 0, Math.PI * 2);
      ctx.fill();

      // Hover highlight ring
      if (isHovered) {
        ctx.strokeStyle = "rgba(255, 240, 200, 0.85)";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(this.x, this.y, r + 7, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Critical warning ring
      if (criticalRatio > 0.05) {
        ctx.strokeStyle = `rgba(255, 70, 45, ${0.35 + criticalRatio * 0.65})`;
        ctx.lineWidth = 2 + criticalRatio * 2;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.arc(this.x, this.y, r + 11 + Math.sin(this.age * 16) * 2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
  }

  class PyrometerGame {
    constructor() {
      this.canvas = document.getElementById("game-canvas");
      this.ctx = this.canvas.getContext("2d");
      this.sound = new SoundEngine();

      // DOM elements
      this.hudTop = document.getElementById("hud-top");
      this.hudBottom = document.getElementById("hud-bottom");
      this.elScore = document.getElementById("hud-score");
      this.elCombo = document.getElementById("hud-combo");
      this.elBest = document.getElementById("hud-best");
      this.elShift = document.getElementById("hud-shift");
      this.elLevelName = document.getElementById("hud-level-name");
      this.elStabilityBar = document.getElementById("hud-stability-bar");
      this.elFilamentTemp = document.getElementById("hud-filament-temp");
      this.elSpectrumTrack = document.getElementById("spectrum-track");
      this.elSpectrumMarker = document.getElementById("spectrum-marker");
      this.elVentBtn = document.getElementById("btn-vent");
      this.elVentCd = document.getElementById("vent-cd");
      this.elMuteBtn = document.getElementById("btn-mute");

      this.overlayStart = document.getElementById("overlay-start");
      this.overlayPause = document.getElementById("overlay-pause");
      this.overlayGameOver = document.getElementById("overlay-gameover");

      this.elFinalScore = document.getElementById("final-score");
      this.elFinalBest = document.getElementById("final-best");
      this.elFinalCombo = document.getElementById("final-combo");
      this.elFinalPerfects = document.getElementById("final-perfects");

      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.state = "START"; // START | PLAYING | PAUSED | GAMEOVER
      this.highScore = Number(localStorage.getItem(HIGH_SCORE_KEY) || 0);

      // Reticle & input state
      this.reticle = { x: this.width / 2, y: this.height / 2 };
      this.keys = new Set();
      this.draggingSpectrum = false;

      // Ambient background sparks
      this.ambientSparks = [];
      this.particles = [];
      this.floatingTexts = [];

      this.resetRunState();
      this.initAmbientSparks();
      this.bindEvents();
      this.handleResize();
      this.updateHUD();

      this.lastTime = performance.now();
      requestAnimationFrame((t) => this.loop(t));
    }

    resetRunState() {
      this.score = 0;
      this.combo = 1;
      this.peakCombo = 1;
      this.perfectCount = 0;
      this.stability = 100;
      this.filamentTemp = 950;
      this.ventCooldown = 0;
      this.shiftIndex = 0;
      this.spawnTimer = 0.6;
      this.shakeTime = 0;
      this.shakeIntensity = 0;
      this.embers = [];
      this.particles = [];
      this.floatingTexts = [];
    }

    initAmbientSparks() {
      this.ambientSparks = Array.from({ length: 65 }, () => ({
        x: Math.random() * this.width,
        y: Math.random() * this.height,
        vy: -lerp(18, 56, Math.random()),
        vx: lerp(-12, 12, Math.random()),
        swayPhase: Math.random() * Math.PI * 2,
        size: lerp(1.1, 3.2, Math.random()),
        alpha: lerp(0.18, 0.68, Math.random()),
        isGold: Math.random() > 0.45,
      }));
    }

    handleResize() {
      this.width = window.innerWidth;
      this.height = window.innerHeight;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);

      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

      this.reticle.x = clamp(this.reticle.x, 0, this.width);
      this.reticle.y = clamp(this.reticle.y, 0, this.height);
    }

    bindEvents() {
      window.addEventListener("resize", () => this.handleResize());

      // Start / Pause / Restart buttons
      document.getElementById("btn-start").addEventListener("click", () => this.startGame());
      document.getElementById("btn-resume").addEventListener("click", () => this.resumeGame());
      document.getElementById("btn-restart-pause").addEventListener("click", () => this.startGame());
      document.getElementById("btn-restart").addEventListener("click", () => this.startGame());

      document.getElementById("btn-pause").addEventListener("click", () => {
        if (this.state === "PLAYING") this.pauseGame();
        else if (this.state === "PAUSED") this.resumeGame();
      });

      this.elMuteBtn.addEventListener("click", () => {
        this.sound.unlock();
        const muted = this.sound.toggleMute();
        this.elMuteBtn.textContent = muted ? "🔇" : "🔊";
      });

      this.elVentBtn.addEventListener("click", () => this.triggerVent());

      // Fine-tune buttons
      document.getElementById("btn-temp-down").addEventListener("click", () => this.adjustFilament(-25));
      document.getElementById("btn-temp-up").addEventListener("click", () => this.adjustFilament(25));

      // Spectrum slider interaction
      const updateFromSpectrumPointer = (clientX) => {
        const rect = this.elSpectrumTrack.getBoundingClientRect();
        const ratio = clamp((clientX - rect.left) / rect.width, 0, 1);
        this.filamentTemp = Math.round(lerp(MIN_TEMP, MAX_TEMP, ratio));
        this.updateHUD();
      };

      this.elSpectrumTrack.addEventListener("pointerdown", (e) => {
        e.stopPropagation();
        this.draggingSpectrum = true;
        this.elSpectrumTrack.setPointerCapture(e.pointerId);
        updateFromSpectrumPointer(e.clientX);
      });

      this.elSpectrumTrack.addEventListener("pointermove", (e) => {
        if (this.draggingSpectrum) {
          updateFromSpectrumPointer(e.clientX);
        }
      });

      this.elSpectrumTrack.addEventListener("pointerup", () => {
        this.draggingSpectrum = false;
      });

      // Canvas pointer controls
      this.canvas.addEventListener("pointermove", (e) => {
        this.reticle.x = e.clientX;
        this.reticle.y = e.clientY;
      });

      this.canvas.addEventListener("pointerdown", (e) => {
        if (this.state !== "PLAYING") return;
        this.sound.unlock();
        this.reticle.x = e.clientX;
        this.reticle.y = e.clientY;

        if (e.button === 2) {
          this.triggerVent();
        } else {
          this.attemptMeasurement();
        }
      });

      this.canvas.addEventListener("contextmenu", (e) => e.preventDefault());

      // Scroll wheel tunes filament temperature
      window.addEventListener(
        "wheel",
        (e) => {
          if (this.state !== "PLAYING") return;
          e.preventDefault();
          const step = e.deltaY < 0 ? 20 : -20;
          this.adjustFilament(step);
        },
        { passive: false }
      );

      // Keyboard controls
      window.addEventListener("keydown", (e) => {
        this.keys.add(e.code);

        if (e.code === "KeyP" || e.code === "Escape") {
          if (this.state === "PLAYING") this.pauseGame();
          else if (this.state === "PAUSED") this.resumeGame();
        } else if (e.code === "KeyM") {
          this.sound.unlock();
          const muted = this.sound.toggleMute();
          this.elMuteBtn.textContent = muted ? "🔇" : "🔊";
        } else if (e.code === "Space" && this.state === "PLAYING") {
          e.preventDefault();
          this.sound.unlock();
          this.attemptMeasurement();
        } else if (e.code === "KeyF" && this.state === "PLAYING") {
          this.triggerVent();
        }
      });

      window.addEventListener("keyup", (e) => {
        this.keys.delete(e.code);
      });
    }

    adjustFilament(delta) {
      const prev = this.filamentTemp;
      this.filamentTemp = clamp(this.filamentTemp + delta, MIN_TEMP, MAX_TEMP);
      if (this.filamentTemp !== prev) {
        this.sound.playTick();
        this.updateHUD();
      }
    }

    startGame() {
      this.sound.unlock();
      this.resetRunState();
      this.state = "PLAYING";

      // Spawn initial embers right away
      const shift = SHIFTS[0];
      this.embers.push(new Ember(this.width, this.height, shift.speedMult));
      this.embers.push(new Ember(this.width, this.height, shift.speedMult));

      this.overlayStart.classList.remove("active");
      this.overlayPause.classList.remove("active");
      this.overlayGameOver.classList.remove("active");
      this.hudTop.classList.remove("hidden");
      this.hudBottom.classList.remove("hidden");
      this.updateHUD();
    }

    pauseGame() {
      this.state = "PAUSED";
      this.overlayPause.classList.add("active");
    }

    resumeGame() {
      this.state = "PLAYING";
      this.overlayPause.classList.remove("active");
      this.lastTime = performance.now();
    }

    endGame() {
      this.state = "GAMEOVER";
      this.hudTop.classList.add("hidden");
      this.hudBottom.classList.add("hidden");

      if (this.score > this.highScore) {
        this.highScore = this.score;
        localStorage.setItem(HIGH_SCORE_KEY, String(this.highScore));
      }

      this.elFinalScore.textContent = this.score.toLocaleString();
      this.elFinalBest.textContent = this.highScore.toLocaleString();
      this.elFinalCombo.textContent = `x${this.peakCombo}`;
      this.elFinalPerfects.textContent = String(this.perfectCount);

      this.overlayGameOver.classList.add("active");
    }

    getHoveredEmber() {
      let best = null;
      let bestDist = Infinity;
      for (const ember of this.embers) {
        const dx = ember.x - this.reticle.x;
        const dy = ember.y - this.reticle.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= ember.radius + 22 && dist < bestDist) {
          best = ember;
          bestDist = dist;
        }
      }
      return best;
    }

    attemptMeasurement() {
      const target = this.getHoveredEmber();
      if (!target) {
        this.spawnFloatingText(this.reticle.x, this.reticle.y - 18, "NO TARGET", "#a99588");
        return;
      }

      const diff = Math.abs(this.filamentTemp - target.temp);
      const signedDiff = Math.round(this.filamentTemp - target.temp);
      const diffLabel = `${signedDiff >= 0 ? "+" : ""}${signedDiff}°C`;

      if (diff <= PERFECT_TOLERANCE) {
        this.combo += 1;
        this.peakCombo = Math.max(this.peakCombo, this.combo);
        this.perfectCount += 1;
        const points = 150 * this.combo;
        this.score += points;
        this.stability = clamp(this.stability + 6, 0, 100);
        this.removeEmber(target, true);
        this.sound.playPerfect();
        this.spawnBurst(target.x, target.y, tempToRGB(target.temp), 22);
        this.spawnFloatingText(target.x, target.y - 24, `PERFECT ${diffLabel} +${points}`, "#7dffb3");
      } else if (diff <= GOOD_TOLERANCE) {
        const points = 60 * this.combo;
        this.score += points;
        this.stability = clamp(this.stability + 2, 0, 100);
        this.removeEmber(target, false);
        this.sound.playGood();
        this.spawnBurst(target.x, target.y, tempToRGB(target.temp), 12);
        this.spawnFloatingText(target.x, target.y - 24, `CALIBRATED ${diffLabel} +${points}`, "#ffd080");
      } else {
        this.combo = 1;
        this.stability = clamp(this.stability - 8, 0, 100);
        target.temp += 65; // Misread agitates the ember
        this.sound.playMiss();
        this.triggerShake(0.18, 5);
        this.spawnFloatingText(target.x, target.y - 24, `MISREAD (${diffLabel})`, "#ff7058");
      }

      this.updateShift();
      this.updateHUD();
      if (this.stability <= 0) {
        this.endGame();
      }
    }

    triggerVent() {
      if (this.state !== "PLAYING" || this.ventCooldown > 0) return;
      this.sound.unlock();
      this.ventCooldown = 10;
      this.stability = clamp(this.stability + 15, 0, 100);
      for (const ember of this.embers) {
        ember.temp = Math.max(MIN_TEMP + 40, ember.temp - 190);
      }
      this.sound.playVent();
      this.spawnFloatingText(this.width / 2, this.height * 0.25, "THERMAL VENT ACTIVATED (-190°C)", "#8ee3ff");
      this.updateHUD();
    }

    removeEmber(target) {
      const idx = this.embers.indexOf(target);
      if (idx !== -1) {
        this.embers.splice(idx, 1);
      }
    }

    updateShift() {
      for (let i = SHIFTS.length - 1; i >= 0; i--) {
        if (this.score >= SHIFTS[i].minScore) {
          this.shiftIndex = i;
          break;
        }
      }
    }

    triggerShake(duration, intensity) {
      this.shakeTime = Math.max(this.shakeTime, duration);
      this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    }

    spawnBurst(x, y, rgb, count) {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * Math.PI * 2;
        const speed = lerp(55, 210, Math.random());
        this.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          life: lerp(0.35, 0.75, Math.random()),
          maxLife: 0.75,
          size: lerp(2, 4.5, Math.random()),
          rgb,
        });
      }
    }

    spawnFloatingText(x, y, text, color) {
      this.floatingTexts.push({
        x,
        y,
        text,
        color,
        life: 1.05,
        maxLife: 1.05,
      });
    }

    updateHUD() {
      this.elScore.textContent = this.score.toLocaleString();
      this.elCombo.textContent = `x${this.combo}`;
      this.elBest.textContent = Math.max(this.highScore, this.score).toLocaleString();

      const shift = SHIFTS[this.shiftIndex];
      this.elShift.textContent = `SHIFT ${this.shiftIndex + 1} · ${shift.name}`;
      if (this.elLevelName) {
        this.elLevelName.textContent = `LEVEL ${this.shiftIndex + 1} · ${shift.levelTitle}`;
      }
      this.elStabilityBar.style.width = `${clamp(this.stability, 0, 100)}%`;

      this.elFilamentTemp.textContent = `${Math.round(this.filamentTemp)}°C`;
      const markerPct = ((this.filamentTemp - MIN_TEMP) / (MAX_TEMP - MIN_TEMP)) * 100;
      this.elSpectrumMarker.style.left = `${clamp(markerPct, 0, 100)}%`;

      if (this.ventCooldown > 0) {
        this.elVentBtn.disabled = true;
        this.elVentCd.textContent = `${Math.ceil(this.ventCooldown)}s`;
      } else {
        this.elVentBtn.disabled = false;
        this.elVentCd.textContent = "READY";
      }
    }

    update(dt) {
      // Ambient sparks always animate for atmospheric furnace backdrop
      for (const s of this.ambientSparks) {
        s.swayPhase += dt * 2.2;
        s.x += (s.vx + Math.sin(s.swayPhase) * 14) * dt;
        s.y += s.vy * dt;
        if (s.y < -10) {
          s.y = this.height + 10;
          s.x = Math.random() * this.width;
        }
        if (s.x < 0) s.x = this.width;
        if (s.x > this.width) s.x = 0;
      }

      if (this.state !== "PLAYING") return;

      // Keyboard reticle movement (WASD / Arrows)
      const moveSpeed = 480;
      let mx = 0;
      let my = 0;
      if (this.keys.has("KeyA") || this.keys.has("ArrowLeft")) mx -= 1;
      if (this.keys.has("KeyD") || this.keys.has("ArrowRight")) mx += 1;
      if (this.keys.has("KeyW") || this.keys.has("ArrowUp")) my -= 1;
      if (this.keys.has("KeyS") || this.keys.has("ArrowDown")) my += 1;
      if (mx !== 0 || my !== 0) {
        const len = Math.hypot(mx, my);
        this.reticle.x = clamp(this.reticle.x + (mx / len) * moveSpeed * dt, 0, this.width);
        this.reticle.y = clamp(this.reticle.y + (my / len) * moveSpeed * dt, 0, this.height);
      }

      // Keyboard filament tuning (Q / E)
      if (this.keys.has("KeyQ")) {
        this.filamentTemp = clamp(this.filamentTemp - 280 * dt, MIN_TEMP, MAX_TEMP);
      }
      if (this.keys.has("KeyE")) {
        this.filamentTemp = clamp(this.filamentTemp + 280 * dt, MIN_TEMP, MAX_TEMP);
      }

      if (this.ventCooldown > 0) {
        this.ventCooldown = Math.max(0, this.ventCooldown - dt);
      }

      if (this.shakeTime > 0) {
        this.shakeTime = Math.max(0, this.shakeTime - dt);
      }

      // Spawn embers
      const shift = SHIFTS[this.shiftIndex];
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0 && this.embers.length < shift.maxEmbers) {
        this.embers.push(new Ember(this.width, this.height, shift.speedMult));
        this.spawnTimer = shift.spawnInterval;
      }

      // Update embers & check critical flares
      for (let i = this.embers.length - 1; i >= 0; i--) {
        const ember = this.embers[i];
        ember.update(dt, this.width, this.height);
        if (ember.temp >= MAX_TEMP) {
          this.embers.splice(i, 1);
          this.stability = clamp(this.stability - 18, 0, 100);
          this.combo = 1;
          this.sound.playFlare();
          this.triggerShake(0.35, 11);
          this.spawnBurst(ember.x, ember.y, { r: 255, g: 110, b: 45 }, 30);
          this.spawnFloatingText(ember.x, ember.y - 20, "CRITICAL FLARE!", "#ff4d2e");
          if (this.stability <= 0) {
            this.updateHUD();
            this.endGame();
            return;
          }
        }
      }

      // Update particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.96;
        p.vy *= 0.96;
        p.life -= dt;
        if (p.life <= 0) this.particles.splice(i, 1);
      }

      // Update floating texts
      for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
        const ft = this.floatingTexts[i];
        ft.y -= 34 * dt;
        ft.life -= dt;
        if (ft.life <= 0) this.floatingTexts.splice(i, 1);
      }

      this.updateHUD();
    }

    draw() {
      const ctx = this.ctx;
      ctx.save();

      // Screen shake offset
      if (this.shakeTime > 0) {
        const sx = (Math.random() - 0.5) * 2 * this.shakeIntensity;
        const sy = (Math.random() - 0.5) * 2 * this.shakeIntensity;
        ctx.translate(sx, sy);
      }

      // Dark brown & obsidian furnace chamber backdrop
      const bg = ctx.createRadialGradient(
        this.width * 0.5,
        this.height * 0.62,
        30,
        this.width * 0.5,
        this.height * 0.5,
        Math.max(this.width, this.height) * 0.78
      );
      bg.addColorStop(0, "#2f1508");
      bg.addColorStop(0.42, "#190b05");
      bg.addColorStop(0.78, "#0c0603");
      bg.addColorStop(1, "#040201");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, this.width, this.height);

      // Molten hearth glow rising from the bottom of the furnace
      const hearthGlow = ctx.createRadialGradient(
        this.width * 0.5,
        this.height * 1.04,
        10,
        this.width * 0.5,
        this.height * 0.98,
        Math.max(this.width * 0.62, 340)
      );
      hearthGlow.addColorStop(0, "rgba(255, 118, 28, 0.32)");
      hearthGlow.addColorStop(0.45, "rgba(185, 58, 12, 0.14)");
      hearthGlow.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = hearthGlow;
      ctx.fillRect(0, 0, this.width, this.height);

      // Subtle forged-iron grid lines
      ctx.strokeStyle = "rgba(255, 145, 55, 0.045)";
      ctx.lineWidth = 1;
      const gridSize = 64;
      ctx.beginPath();
      for (let x = 0; x < this.width; x += gridSize) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, this.height);
      }
      for (let y = 0; y < this.height; y += gridSize) {
        ctx.moveTo(0, y);
        ctx.lineTo(this.width, y);
      }
      ctx.stroke();

      // Ambient rising furnace sparks (gold & glowing orange)
      for (const s of this.ambientSparks) {
        ctx.fillStyle = s.isGold
          ? `rgba(255, 212, 105, ${s.alpha})`
          : `rgba(255, 122, 35, ${s.alpha})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw embers
      const hovered = this.state === "PLAYING" ? this.getHoveredEmber() : null;
      for (const ember of this.embers) {
        ember.draw(ctx, ember === hovered);
      }

      // Draw burst particles
      for (const p of this.particles) {
        const alpha = clamp(p.life / p.maxLife, 0, 1);
        ctx.fillStyle = rgbString(p.rgb, alpha);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }

      // Draw floating telemetry text
      ctx.font = "700 14px Consolas, monospace";
      ctx.textAlign = "center";
      for (const ft of this.floatingTexts) {
        const alpha = clamp(ft.life / ft.maxLife, 0, 1);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = ft.color;
        ctx.fillText(ft.text, ft.x, ft.y);
      }
      ctx.globalAlpha = 1;

      // Draw Optical Pyrometer Reticle when playing
      if (this.state === "PLAYING") {
        this.drawReticle(ctx, hovered);
      }

      ctx.restore();
    }

    drawReticle(ctx, hovered) {
      const { x, y } = this.reticle;
      const filamentRGB = tempToRGB(this.filamentTemp);

      // Outer brass sight ring
      ctx.strokeStyle = "rgba(255, 200, 130, 0.72)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(x, y, 36, 0, Math.PI * 2);
      ctx.stroke();

      // Glowing reference filament ring (compare directly against target ember!)
      ctx.strokeStyle = rgbString(filamentRGB, 0.96);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(x, y, 22, -Math.PI * 0.75, Math.PI * 0.75);
      ctx.stroke();

      // Crosshair ticks
      ctx.strokeStyle = "rgba(255, 240, 220, 0.65)";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x - 44, y);
      ctx.lineTo(x - 28, y);
      ctx.moveTo(x + 28, y);
      ctx.lineTo(x + 44, y);
      ctx.moveTo(x, y - 44);
      ctx.lineTo(x, y - 28);
      ctx.moveTo(x, y + 28);
      ctx.lineTo(x, y + 44);
      ctx.stroke();

      // Reticle readout tag
      ctx.font = "700 12px Consolas, monospace";
      ctx.textAlign = "left";
      ctx.fillStyle = rgbString(filamentRGB, 1);
      ctx.fillText(`FIL ${Math.round(this.filamentTemp)}°C`, x + 44, y - 6);

      if (hovered) {
        const diff = Math.abs(this.filamentTemp - hovered.temp);
        const matchColor =
          diff <= PERFECT_TOLERANCE ? "#7dffb3" : diff <= GOOD_TOLERANCE ? "#ffd080" : "#ff8670";
        ctx.fillStyle = matchColor;
        ctx.fillText(`TGT ${Math.round(hovered.temp)}°C`, x + 44, y + 12);
      }
    }

    loop(now) {
      const dt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now;

      this.update(dt);
      this.draw();

      requestAnimationFrame((t) => this.loop(t));
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    new PyrometerGame();
  });
})();
