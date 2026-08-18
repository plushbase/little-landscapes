"use client";

import { useId, type CSSProperties } from "react";
import type {
  UberWaterOverrides,
  UberWaterPresetName,
} from "../types";
import {
  gammaChannelToLinear,
  linearChannelToGamma,
  resolveUberWaterPreset,
  uberWaterLabel,
  uberWaterPropertyDefinition,
  uberWaterRange,
  UBER_HDR_COLOR_KEYS,
  UBER_WATER_PRESET_NAMES,
  UBER_WATER_SECTIONS,
  UBER_WATER_TEXTURE_OPTIONS,
  UBER_WATER_TEXTURE_SLOTS,
} from "./uberWaterPresets";

interface UberWaterInspectorProps {
  presetName: UberWaterPresetName;
  overrides: UberWaterOverrides;
  onSelectPreset: (presetName: UberWaterPresetName) => void;
  onLiveOverrides: (overrides: UberWaterOverrides) => void;
  onCommitOverrides: (overrides: UberWaterOverrides, message: string) => void;
  onBeginGesture: () => void;
  onCommitGesture: (label: string, value: string) => void;
}

function colorChannelToHex(channel: number) {
  return Math.round(Math.max(0, Math.min(1, channel)) * 255)
    .toString(16)
    .padStart(2, "0");
}

function uberColorHex(key: string, color: number[]) {
  const intensity = UBER_HDR_COLOR_KEYS.has(key)
    ? Math.max(1, color[0] ?? 0, color[1] ?? 0, color[2] ?? 0)
    : 1;
  const channels = UBER_HDR_COLOR_KEYS.has(key)
    ? [
        linearChannelToGamma((color[0] ?? 0) / intensity),
        linearChannelToGamma((color[1] ?? 0) / intensity),
        linearChannelToGamma((color[2] ?? 0) / intensity),
      ]
    : color;
  return `#${colorChannelToHex(channels[0] ?? 0)}${colorChannelToHex(channels[1] ?? 0)}${colorChannelToHex(channels[2] ?? 0)}`;
}

function hexChannels(value: string) {
  const raw = value.replace("#", "");
  return [0, 2, 4].map((offset) => Number.parseInt(raw.slice(offset, offset + 2), 16) / 255);
}

function InspectorRange({
  label,
  value,
  min,
  max,
  step,
  onChange,
  onBegin,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  onBegin: () => void;
  onCommit: () => void;
}) {
  const inputId = useId();
  const labelId = `${inputId}-label`;
  const progress = ((value - min) / Math.max(max - min, 0.0001)) * 100;
  return (
    <div className="range-control">
      <span className="range-heading">
        <span id={labelId}>{label}</span>
        <output>{Number.isInteger(step) ? Math.round(value) : value.toFixed(step < 0.1 ? 2 : 1)}</output>
      </span>
      <input
        id={inputId}
        aria-labelledby={labelId}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--range-progress": `${progress}%` } as CSSProperties}
        onPointerDown={onBegin}
        onPointerUp={onCommit}
        onKeyDown={onBegin}
        onKeyUp={onCommit}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

function InspectorColor({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="color-control">
      <span>{label}</span>
      <span>
        <code>{value}</code>
        <input
          type="color"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-label={label}
        />
      </span>
    </label>
  );
}

function InspectorToggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: () => void;
}) {
  return (
    <button
      type="button"
      className={`toggle-row ${checked ? "is-on" : ""}`}
      onClick={onChange}
      aria-pressed={checked}
    >
      <span><strong>{label}</strong></span>
      <span className="switch" aria-hidden="true"><span /></span>
    </button>
  );
}

export default function UberWaterInspector({
  presetName,
  overrides,
  onSelectPreset,
  onLiveOverrides,
  onCommitOverrides,
  onBeginGesture,
  onCommitGesture,
}: UberWaterInspectorProps) {
  const resolved = resolveUberWaterPreset(presetName, overrides);

  const nextOverrides = <K extends keyof UberWaterOverrides>(
    group: K,
    key: string,
    value: NonNullable<UberWaterOverrides[K]>[string],
  ): UberWaterOverrides => ({
    ...overrides,
    [group]: {
      ...(overrides[group] ?? {}),
      [key]: value,
    },
  });

  const control = (key: string) => {
    const definition = uberWaterPropertyDefinition(key);
    const label = uberWaterLabel(key);
    if (!definition) return null;

    if (definition.type === "2D") {
      const value = resolved.textures[key] ?? null;
      return (
        <label className="select-control uber-texture-control" key={key}>
          <span>{label}</span>
          <select
            value={value ?? ""}
            onChange={(event) => onCommitOverrides(
              nextOverrides("textures", key, event.target.value || null),
              `${label} texture changed`,
            )}
          >
            {UBER_WATER_TEXTURE_OPTIONS.map((option) => (
              <option key={option ?? "source-default"} value={option ?? ""}>
                {option ?? (key === "_Normal_Map" ? "Flat normal" : "White / none")}
              </option>
            ))}
          </select>
        </label>
      );
    }

    if (definition.type === "Color") {
      const color = resolved.colors[key] ?? [1, 1, 1, 1];
      const hdr = UBER_HDR_COLOR_KEYS.has(key);
      const intensity = hdr ? Math.max(1, color[0] ?? 0, color[1] ?? 0, color[2] ?? 0) : 1;
      return (
        <div className="uber-color-stack" key={key}>
          <InspectorColor
            label={label}
            value={uberColorHex(key, color)}
            onChange={(value) => {
              const channels = hexChannels(value);
              const rgb = hdr
                ? channels.map((channel) => gammaChannelToLinear(channel) * intensity)
                : channels;
              onCommitOverrides(
                nextOverrides("colors", key, [rgb[0], rgb[1], rgb[2], color[3] ?? 1]),
                `${label} color changed`,
              );
            }}
          />
          {hdr && (
            <InspectorRange
              label={`${label} intensity`}
              value={intensity}
              min={0.1}
              max={32}
              step={0.1}
              onBegin={onBeginGesture}
              onChange={(nextIntensity) => {
                const currentIntensity = Math.max(0.0001, intensity);
                onLiveOverrides(nextOverrides(
                  "colors",
                  key,
                  [
                    (color[0] ?? 0) / currentIntensity * nextIntensity,
                    (color[1] ?? 0) / currentIntensity * nextIntensity,
                    (color[2] ?? 0) / currentIntensity * nextIntensity,
                    color[3] ?? 1,
                  ],
                ));
              }}
              onCommit={() => onCommitGesture(`${label} intensity`, intensity.toFixed(2))}
            />
          )}
          <InspectorRange
            label={`${label} alpha`}
            value={color[3] ?? 1}
            min={0}
            max={1}
            step={0.01}
            onBegin={onBeginGesture}
            onChange={(alpha) => onLiveOverrides(nextOverrides(
              "colors",
              key,
              [color[0] ?? 0, color[1] ?? 0, color[2] ?? 0, alpha],
            ))}
            onCommit={() => onCommitGesture(`${label} alpha`, (color[3] ?? 1).toFixed(2))}
          />
        </div>
      );
    }

    if (definition.type === "Vector") {
      const vector = resolved.vectors[key] ?? [0, 0, 0, 0];
      return (
        <div className="uber-vector-stack" key={key}>
          <span className="mini-label">{label}</span>
          {(["X", "Y", "Z", "W"] as const).map((axis, index) => (
            <InspectorRange
              key={`${key}-${axis}`}
              label={axis}
              value={vector[index] ?? 0}
              min={Math.min(-4, (vector[index] ?? 0) - 1)}
              max={Math.max(4, (vector[index] ?? 0) + 1)}
              step={0.01}
              onBegin={onBeginGesture}
              onChange={(value) => {
                const next = [...vector];
                next[index] = value;
                onLiveOverrides(nextOverrides("vectors", key, next));
              }}
              onCommit={() => onCommitGesture(`${label} ${axis}`, String(vector[index] ?? 0))}
            />
          ))}
        </div>
      );
    }

    const value = resolved.floats[key] ?? 0;
    const isToggle = definition.attrs.some((attribute) => attribute.includes("Toggle"));
    if (isToggle) {
      return (
        <InspectorToggle
          key={key}
          label={label}
          checked={value >= 0.5}
          onChange={() => onCommitOverrides(
            nextOverrides("floats", key, value >= 0.5 ? 0 : 1),
            `${label} ${value >= 0.5 ? "off" : "on"}`,
          )}
        />
      );
    }

    const range = uberWaterRange(key, value);
    return (
      <InspectorRange
        key={key}
        label={label}
        value={value}
        min={range.min}
        max={range.max}
        step={range.step}
        onBegin={onBeginGesture}
        onChange={(nextValue) => onLiveOverrides(nextOverrides("floats", key, nextValue))}
        onCommit={() => onCommitGesture(label, value.toFixed(3))}
      />
    );
  };

  return (
    <>
      <section className="control-section">
        <div className="section-title">
          <span>Source presets</span>
          <span className="source-badge">8 exact presets</span>
        </div>
        <div className="preset-grid uber-preset-grid">
          {UBER_WATER_PRESET_NAMES.map((name) => (
            <button
              type="button"
              key={name}
              className={presetName === name ? "is-active" : ""}
              onClick={() => onSelectPreset(name)}
            >
              {name === "wavy2" ? "Wavy 2" : name[0].toUpperCase() + name.slice(1)}
            </button>
          ))}
        </div>
        <p className="section-copy">
          Presets retain the source values, color-space rules, keywords, and all {UBER_WATER_TEXTURE_SLOTS.length} texture slots. Only the selected texture family is requested by the renderer.
        </p>
      </section>

      <section className="control-section">
        <div className="section-title"><span>Core layers</span></div>
        <div className="toggle-stack compact-toggles">
          {[
            "_Enable_SurfaceFoam",
            "_Enable_Intersection",
            "_ENABLESHORELINE",
            "_ENABLE_UNDERWATERLAYER",
            "_ENABLENORMAL",
            "_ENABLEPLANERREFLECTION",
            "_ENABLEREFRACTION",
            "_ENABLECAUSTICS",
            "_ENABLEWAVE",
          ].map(control)}
        </div>
      </section>

      <section className="control-section tweakables uber-water-inspector">
        <div className="section-title">
          <span>Complete source inspector</span>
          <span className="source-badge">100 live properties</span>
        </div>
        <p className="section-copy">
          Every live source float, vector, color, alpha, HDR intensity, and texture slot is editable here. Queue-only metadata and dead legacy material history are excluded.
        </p>
        {UBER_WATER_SECTIONS.map((section, sectionIndex) => (
          <details key={section.title} open={sectionIndex === 0}>
            <summary>{section.title}</summary>
            {section.keys.map(control)}
          </details>
        ))}
        <button
          type="button"
          className="secondary-action"
          onClick={() => onCommitOverrides({}, `${presetName} water preset restored exactly`)}
        >
          Restore exact preset values
        </button>
      </section>
    </>
  );
}
