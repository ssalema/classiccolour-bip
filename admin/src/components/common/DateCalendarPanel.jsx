import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { DateCalendar } from '@mui/x-date-pickers/DateCalendar';
import 'dayjs/locale/en-gb';

/** LocalizedDatePicker's calendar. Its own chunk, so the date-picker library loads only when first needed. */
export default function DateCalendarPanel(props) {
  return (
    <LocalizationProvider dateAdapter={AdapterDayjs} adapterLocale="en-gb">
      <DateCalendar {...props} />
    </LocalizationProvider>
  );
}
