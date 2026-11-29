import React from 'react';

export interface SettingsShape {
  autotradeEnabled: boolean;
  teleportAnywayEnabled: boolean;
  successPauseEnabled: boolean;
  pressF5AfterSuccess: boolean;
  useMLDetector: boolean;
  fileLoggingEnabled: boolean;
}

interface CheckboxesProps {
  settings: SettingsShape;
  onToggle: (key: keyof SettingsShape, value: boolean | number) => void;
  keys: ReadonlyArray<keyof SettingsShape>;
}

const TOGGLE_LABELS: Record<keyof SettingsShape, string> = {
  autotradeEnabled: 'Автотрейд',
  teleportAnywayEnabled: 'Teleport Anyway',
  successPauseEnabled: 'Пауза после ТП',
  pressF5AfterSuccess: 'Tp to HO (F5)',
  useMLDetector: 'ML-детектор',
  fileLoggingEnabled: 'Лог в файл',
};

export const Toggle: React.FC<{
  checked: boolean;
  settingKey: keyof SettingsShape;
  onChange: (key: keyof SettingsShape, checked: boolean) => void;
}> = ({ checked, settingKey, onChange }) => (
  <label className="toggle">
    <input
      type="checkbox"
      checked={checked}
      onChange={e => onChange(settingKey, e.target.checked)}
    />
    <span className="toggle-track"><span className="toggle-thumb" /></span>
    <span>{TOGGLE_LABELS[settingKey]}</span>
  </label>
);

const Checkboxes: React.FC<CheckboxesProps> = ({ settings, onToggle, keys }) => (
  <div className="setting-row">
    {keys.map(key => (
      <Toggle
        key={key}
        settingKey={key}
        checked={Boolean(settings[key])}
        onChange={onToggle}
      />
    ))}
  </div>
);

export default Checkboxes;
