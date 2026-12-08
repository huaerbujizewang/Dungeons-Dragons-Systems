"use strict";

class DungeonAudio {
  constructor(settings = {}) {
    this.settings = { effects: settings.effects ?? true, music: settings.music ?? false };
    this.context = null;
    this.musicStep = 0;
    this.nextBeat = 0;
    this.sounds = {
      build: [[275, 520, 0.14, "sine"], [380, 620, 0.13, "sine", 0.05]],
      move: [[340, 520, 0.11, "sine"]],
      confirm: [[440, 665, 0.15, "sine"]],
      start: [[160, 95, 0.42, "triangle"], [295, 150, 0.3, "sine", 0.08]],
      door: [[95, 62, 0.26, "triangle"]],
      bow: [[720, 190, 0.15, "triangle"]],
      magic: [[320, 840, 0.24, "sine"], [790, 335, 0.18, "sine", 0.04]],
      swing: [[310, 110, 0.14, "triangle"]],
      impact: [[165, 56, 0.17, "triangle"]],
      miss: [[330, 110, 0.1, "sine"]],
      shield: [[965, 600, 0.22, "triangle"], [1350, 900, 0.12, "sine"]],
      critical: [[225, 65, 0.23, "triangle"], [510, 120, 0.14, "triangle"]],
      trap: [[450, 82, 0.31, "triangle"]],
      heal: [[420, 550, 0.29, "sine"], [660, 880, 0.3, "sine", 0.09]],
      loot: [[465, 580, 0.16, "sine"], [680, 840, 0.2, "sine", 0.07]],
      discover: [[345, 420, 0.21, "sine"], [463, 620, 0.23, "sine", 0.13]],
      end: [[392, 330, 0.24, "sine"], [294, 196, 0.46, "sine", 0.18]]
    };
    this.lastSound = {};
  }

  unlock() {
    if (!this.settings.effects && !this.settings.music) return;
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (!Audio) return;
    if (!this.context) {
      this.context = new Audio();
      this.musicBus = this.context.createGain();
      this.musicBus.gain.value = this.settings.music ? 1 : 0;
      this.musicBus.connect(this.context.destination);
      this.effectBus = this.context.createGain();
      this.effectBus.gain.value = this.settings.effects ? 1 : 0;
      this.effectBus.connect(this.context.destination);
      setInterval(() => this.music(), 140);
    }
    if (this.context.state === "suspended") this.context.resume().catch(() => {});
  }

  tone(bus, start, from, to, duration, shape, volume, attack = 0.016) {
    const oscillator = this.context.createOscillator();
    const envelope = this.context.createGain();
    oscillator.connect(envelope);
    envelope.connect(bus);
    oscillator.type = shape;
    oscillator.frequency.setValueAtTime(from, start);
    oscillator.frequency.exponentialRampToValueAtTime(to, start + duration);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(volume, start + attack);
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  }

  play(name) {
    if (!this.settings.effects || this.context?.state !== "running") return;
    const time = this.context.currentTime;
    if (time - (this.lastSound[name] ?? -1) < 0.068) return;
    this.lastSound[name] = time;
    for (const [from, to, length, shape, offset = 0] of this.sounds[name] || []) {
      this.tone(this.effectBus, time + offset, from, to, length, shape, 0.067);
    }
  }

  toggle(key) {
    this.settings[key] = !this.settings[key];
    this.unlock();
    if (this.context) {
      const bus = key === "music" ? this.musicBus : this.effectBus;
      bus.gain.setTargetAtTime(this.settings[key] ? 1 : 0, this.context.currentTime, 0.055);
    }
    return this.settings[key];
  }

  music() {
    if (!this.settings.music || document.hidden || this.context?.state !== "running") return;
    const now = this.context.currentTime;
    if (this.nextBeat < now) this.nextBeat = now + 0.04;
    const notes = [55, 62, null, 65, 60, null, 57, 60, 50, 57, null, 60, 52, null, 57, 52];
    const hz = note => 440 * 2 ** ((note - 69) / 12);
    while (this.nextBeat < now + 0.22) {
      const beat = this.musicStep % notes.length;
      const note = notes[beat];
      if (note) this.tone(this.musicBus, this.nextBeat, hz(note), hz(note), 1.42, "sine", 0.022, 0.12);
      if (beat % 4 === 0) {
        const bass = hz([43, 48, 38, 40][Math.floor(beat / 4)]);
        this.tone(this.musicBus, this.nextBeat, bass, bass, 2.65, "sine", 0.035, 0.34);
      }
      this.nextBeat += 0.64;
      this.musicStep++;
    }
  }
}
