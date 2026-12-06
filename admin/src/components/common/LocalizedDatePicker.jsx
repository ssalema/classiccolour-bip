import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Calendar as CalendarTodayOutlinedIcon, X as CloseIcon } from 'lucide-react';
import { Box, CircularProgress, IconButton, InputAdornment, Popover, TextField } from '@mui/material';
import { appTime, appWall, isValidDate } from '../../utils/appTime';

const loadCalendar = () => import('./DateCalendarPanel');
const DateCalendarPanel = lazy(loadCalendar);
// Warm the chunk when the user reaches for the calendar button, so it is usually ready on click.
const preloadCalendar = () => loadCalendar().catch(() => {});

const FORMAT = 'DD/MM/YYYY';
/** MUI's calendar is a fixed 320px; narrower phones shrink it to the screen (7 day columns still fit at 280px). */
const CALENDAR_WIDTH = 'min(320px, calc(100vw - 16px))';

/** "06072026" -> "06/07/2026". Partial input keeps only the digits typed so far. */
function maskDigits(digits) {
  const d = digits.slice(0, 8);
  return [d.slice(0, 2), d.slice(2, 4), d.slice(4, 8)].filter(Boolean).join('/');
}

function toText(value) {
  return isValidDate(value) ? appTime(value).format(FORMAT) : '';
}

/**
 * Masked DD/MM/YYYY text input plus the calendar popup. Hand-rolled because MUI's field shows
 * placeholder letters (YYYY) that can't be turned off. `onChange` fires only for a complete, valid date.
 */
export function LocalizedDatePicker({
  label,
  value,
  onChange,
  minDate,
  maxDate,
  disabled,
  slotProps = {},
  format: _format,
  ...rest
}) {
  const { textField: textFieldProps = {}, field: fieldProps = {} } = slotProps;
  const { onBlur: onBlurProp, error: errorProp, helperText: helperTextProp, ...textFieldRest } = textFieldProps;
  const { clearable } = fieldProps;

  const [text, setText] = useState(() => toText(value));
  const [issue, setIssue] = useState('');
  const [anchorEl, setAnchorEl] = useState(null);
  const anchorRef = useRef(null);

  const committed = toText(value);

  // Sync with the committed value (calendar pick, clear, reset). Keyed on the formatted string so a
  // new dayjs object on every parent render doesn't wipe the message shown.
  useEffect(() => {
    setText((current) => (current === committed ? current : committed));
    setIssue('');
  }, [committed]);

  const rangeIssue = (date) => {
    if (minDate && date.isBefore(appTime(minDate), 'day')) return `Date can't be before ${appTime(minDate).format(FORMAT)}`;
    if (maxDate && date.isAfter(appTime(maxDate), 'day')) return `Date can't be after ${appTime(maxDate).format(FORMAT)}`;
    return '';
  };

  const handleTextChange = (event) => {
    const next = maskDigits(event.target.value.replace(/\D/g, ''));
    setText(next);

    if (next === '') {
      setIssue('');
      if (value) onChange?.(null);
      return;
    }
    if (next.length < FORMAT.length) {
      setIssue(''); // still typing
      return;
    }

    const parsed = appWall(next, FORMAT);
    if (!parsed.isValid()) {
      setIssue('Invalid date');
      return;
    }
    const outOfRange = rangeIssue(parsed);
    setIssue(outOfRange);
    if (!outOfRange) onChange?.(parsed);
  };

  const handleBlur = (event) => {
    // Half-typed or rejected input reverts to the date that is actually applied.
    if (text !== committed) setText(committed);
    setIssue('');
    onBlurProp?.(event);
  };

  const handleClear = () => {
    setText('');
    setIssue('');
    onChange?.(null);
  };

  const handleCalendarChange = (date) => {
    setText(toText(date));
    setIssue('');
    onChange?.(date);
    setAnchorEl(null);
  };

  const showClear = Boolean(clearable && text && !disabled);

  return (
    <>
      <TextField
        {...rest}
        {...textFieldRest}
        inputRef={anchorRef}
        label={label}
        value={text}
        disabled={disabled}
        onChange={handleTextChange}
        onBlur={handleBlur}
        error={Boolean(issue) || Boolean(errorProp)}
        helperText={issue || helperTextProp}
        slotProps={{
          htmlInput: { inputMode: 'numeric', placeholder: FORMAT.toLowerCase(), maxLength: FORMAT.length, 'aria-label': label },
          input: {
            endAdornment: (
              <InputAdornment position="end" sx={{ gap: 0.25 }}>
                {showClear && (
                  <IconButton size="small" edge={false} aria-label={`Clear ${label ?? 'date'}`} onClick={handleClear}>
                    <CloseIcon size={18} />
                  </IconButton>
                )}
                <IconButton
                  size="small"
                  edge="end"
                  aria-label={`Choose ${label ?? 'date'}`}
                  disabled={disabled}
                  onMouseEnter={preloadCalendar}
                  onFocus={preloadCalendar}
                  onClick={() => setAnchorEl(anchorRef.current)}
                >
                  <CalendarTodayOutlinedIcon size={18} />
                </IconButton>
              </InputAdornment>
            ),
          },
        }}
      />

      <Popover
        open={Boolean(anchorEl)}
        anchorEl={anchorEl}
        onClose={() => setAnchorEl(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        transformOrigin={{ vertical: 'top', horizontal: 'left' }}
        // The calendar is 320px wide; on 320px phones keep it on screen with an 8px gutter.
        marginThreshold={8}
      >
        {/* Same footprint as the calendar, so the popup doesn't jump when it arrives. */}
        <Suspense
          fallback={
            <Box sx={{ width: CALENDAR_WIDTH, height: 334, display: 'grid', placeItems: 'center' }}>
              <CircularProgress size={24} />
            </Box>
          }
        >
          <DateCalendarPanel
            sx={{ width: CALENDAR_WIDTH }}
            value={isValidDate(value) ? appTime(value) : null}
            onChange={handleCalendarChange}
            minDate={minDate ? appTime(minDate) : undefined}
            maxDate={maxDate ? appTime(maxDate) : undefined}
          />
        </Suspense>
      </Popover>
    </>
  );
}
