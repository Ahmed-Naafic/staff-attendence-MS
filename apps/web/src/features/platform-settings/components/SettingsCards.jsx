import { useMemo } from 'react';
import { Button, Card, CardContent, CardHeader, Input, Select, Switch, Textarea } from '../../../components/ui';
import { DEFAULT_PLATFORM_NAME } from '../../branding';
import { DESCRIPTION_MAX, textLength } from '../utils/generalRules.js';
import {
  configurationItems,
  dateFormatOptions,
  firstDayOptions,
  languageOptions,
  timeFormatOptions,
  timezoneOptions,
  UNAVAILABLE,
} from '../utils/settingsOptions.js';

import { t } from '../../../i18n/index.js';
// Shown when no value is stored yet.
const NOT_SET = t('Not set');

/** Hint for a field whose saved value breaks the approved rules (kept until changed). */
const conflictHint = (problem) => problem && t('The saved value does not meet the current rules: {problem}', { problem });

/**
 * Platform name, description and public contact details. The name is saved in Branding and shown
 * here read-only (`platformName`, '' when not set; `onEditName` opens Branding). The other fields
 * are edited here and saved with Save Settings. `values`, `errors` and `conflicts` are keyed by
 * field; `onChange(field, value)`; `disabled` while saving.
 */
export function PlatformInfoCard({ values, errors, conflicts, onChange, disabled, platformName, onEditName }) {
  const field = (name) => ({
    name,
    value: values[name],
    onChange: (event) => onChange(name, event.target.value),
    error: errors[name],
    readOnly: disabled,
    placeholder: NOT_SET,
  });
  const descriptionLength = textLength(values.description.trim());
  return (
    <Card as="section" aria-labelledby="settings-information">
      <CardHeader titleAs="h2" title={<span id="settings-information">{t('Platform Information')}</span>} description={t('Basic information about the platform.')} />
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Input
            label={t('Platform name')}
            value={platformName}
            placeholder={t('Not set: {DEFAULT_PLATFORM_NAME} is shown', { DEFAULT_PLATFORM_NAME })}
            readOnly
            hint={t('Read only here. The platform name is changed in Branding.')}
          />
          <Button variant="outline" size="sm" className="self-start" onClick={onEditName}>
            {t('Change in Branding')}
          </Button>
        </div>
        <Textarea
          label={t('Platform description')}
          rows={3}
          {...field('description')}
          hint={conflictHint(conflicts.description) || t('Optional. {descriptionLength} of {DESCRIPTION_MAX} characters.', { descriptionLength, DESCRIPTION_MAX })}
        />
        <Input
          label={t('Support email')}
          type="email"
          autoComplete="off"
          {...field('supportEmail')}
          hint={conflictHint(conflicts.supportEmail) || t('Optional. Saved in lower case.')}
        />
        <Input
          label={t('Support phone')}
          type="tel"
          autoComplete="off"
          {...field('supportPhone')}
          placeholder="+252612345678"
          hint={conflictHint(conflicts.supportPhone) || t('Optional. International format: + and up to 15 digits, no spaces.')}
        />
        <Input
          label={t('Website URL')}
          type="url"
          autoComplete="off"
          {...field('websiteUrl')}
          placeholder={t('https://www.example.com')}
          hint={conflictHint(conflicts.websiteUrl) || t('Optional. A full https:// address.')}
        />
        <Input
          label={t('Android app link')}
          type="url"
          autoComplete="off"
          {...field('androidAppUrl')}
          placeholder="https://expo.dev/artifacts/eas/….apk"
          hint={conflictHint(conflicts.androidAppUrl) || t('Optional. The download link of the latest Android app (APK). Every school’s users see it under Install app.')}
        />
      </CardContent>
    </Card>
  );
}

// The choices, plus the saved value when it is not one of them (kept until changed, never selectable again).
function withSaved(options, saved) {
  if (!saved || options.some((option) => option.value === saved)) return options;
  return [...options, { value: saved, label: t('{saved} (no longer available)', { saved }), disabled: true }];
}

/**
 * Default timezone, language, date and time formats and first day of the week, saved with Save
 * Settings. The time zone is stored as its IANA name (e.g. Africa/Mogadishu) and controls the
 * platform's dates: Reports and Dashboard days and months, and dates and times shown in the app.
 */
export function LocalizationCard({ values, savedValues, errors, conflicts, onChange, disabled }) {
  const dateFormats = useMemo(() => dateFormatOptions(), []);
  const timezones = useMemo(() => timezoneOptions(), []);
  const field = (name, options, hint) => ({
    name,
    options: withSaved(options, savedValues[name]),
    value: values[name],
    // A choice cannot be unset once saved; until then "Not set" is shown.
    placeholder: NOT_SET,
    required: true,
    onChange: (event) => onChange(name, event.target.value),
    error: errors[name],
    disabled,
    hint: conflictHint(conflicts[name]) || hint,
  });
  return (
    <Card as="section" aria-labelledby="settings-localization">
      <CardHeader
        titleAs="h2"
        title={<span id="settings-localization">{t('Timezone & Localization')}</span>}
        description={t('Default timezone and formats for the platform.')}
      />
      <CardContent className="flex flex-col gap-4">
        <Select
          label={t('Default timezone')}
          {...field('timezone', timezones, t('Used for dates and times across the platform, and for the days and months in Reports and the Dashboard. Not set: UTC.'))}
        />
        <Select label={t('Default language')} {...field('language', languageOptions, t('Texts without a translation are shown in English. Each person chooses Somali, Arabic or English for themselves.'))} />
        <Select label={t('Date format')} {...field('dateFormat', dateFormats, t('Used for dates shown in the app. Not set: Jan 12, 2026.'))} />
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <Select label={t('Time format')} {...field('timeFormat', timeFormatOptions, t('Used for times shown in the app. Not set: 24-hour.'))} />
          <Select label={t('First day of week')} {...field('firstDayOfWeek', firstDayOptions, t('Saved for calendars; no calendar uses it yet.'))} />
        </div>
      </CardContent>
    </Card>
  );
}

/**
 * Platform-wide switches, shown read-only: each one depends on workflow rules
 * (registration, approval, notifications, maintenance) that are not approved yet.
 * They are not stored either, so without values each switch is off and marked "Not set".
 */
export function ConfigurationCard({ values }) {
  return (
    <Card as="section" aria-labelledby="settings-configuration">
      <CardHeader
        titleAs="h2"
        title={<span id="settings-configuration">{t('Platform Configuration')}</span>}
        description={t('General platform options.')}
      />
      <CardContent className="flex flex-col gap-4">
        <p id="settings-configuration-note" className="rounded-md bg-muted px-3 py-2 text-caption text-fg-secondary">
          {t('Read only. {rules}', { rules: UNAVAILABLE.rules })}
        </p>
        <ul className="flex flex-col gap-3.5">
          {configurationItems.map((item) => (
            <li key={item.key} className="flex items-start justify-between gap-3">
              <Switch label={item.label} description={item.description} checked={values?.[item.key] === true} disabled />
              <span className="mt-0.5 shrink-0 text-caption font-medium text-fg-secondary">
                {values?.[item.key] === undefined || values?.[item.key] === null ? (
                  NOT_SET
                ) : (
                  <span aria-hidden="true">{values[item.key] ? t('On') : t('Off')}</span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
