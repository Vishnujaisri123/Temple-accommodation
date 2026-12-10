import React, { useMemo, useRef, useState } from 'react';
import {
  CALENDAR_WEEKDAY_SHORT,
  formatCalendarDateSummary,
  getMonthGridData,
  parseIsoDateParts,
  shiftYearMonth
} from '../../utils/dateTime';

interface InlineMonthCalendarProps {
  selectedDate: string;
  todayKolkata: string;
  onSelectDate: (dateStr: string) => void;
  soldOutDates?: ReadonlySet<string>;
}

/**
 * Always-open inline 7-column Asia/Kolkata month calendar with keyboard support,
 * disabled past dates, subtle today outline, strong gold selection highlight,
 * and backend-confirmed sold-out indicators.
 */
export const InlineMonthCalendar: React.FC<InlineMonthCalendarProps> = ({
  selectedDate,
  todayKolkata,
  onSelectDate,
  soldOutDates
}) => {
  const todayParts = useMemo(
    () => parseIsoDateParts(todayKolkata) || { year: new Date().getFullYear(), month: new Date().getMonth(), day: 1 },
    [todayKolkata]
  );

  const [viewMonth, setViewMonth] = useState<{ year: number; month: number }>(() => {
    const selectedParts = parseIsoDateParts(selectedDate);
    if (selectedParts && selectedDate >= todayKolkata) {
      return { year: selectedParts.year, month: selectedParts.month };
    }
    return { year: todayParts.year, month: todayParts.month };
  });

  const dayButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const grid = useMemo(
    () => getMonthGridData(viewMonth.year, viewMonth.month),
    [viewMonth.year, viewMonth.month]
  );

  const isAtMinMonth =
    viewMonth.year < todayParts.year ||
    (viewMonth.year === todayParts.year && viewMonth.month <= todayParts.month);

  const maxAllowed = useMemo(
    () => shiftYearMonth(todayParts.year, todayParts.month, 12),
    [todayParts.year, todayParts.month]
  );

  const isAtMaxMonth =
    viewMonth.year > maxAllowed.year ||
    (viewMonth.year === maxAllowed.year && viewMonth.month >= maxAllowed.month);

  const handlePrevMonth = () => {
    if (isAtMinMonth) return;
    setViewMonth((prev) => shiftYearMonth(prev.year, prev.month, -1));
  };

  const handleNextMonth = () => {
    if (isAtMaxMonth) return;
    setViewMonth((prev) => shiftYearMonth(prev.year, prev.month, 1));
  };

  const enabledDaysInMonth = useMemo(
    () => grid.days.filter((d) => d.dateStr >= todayKolkata),
    [grid.days, todayKolkata]
  );

  const handleDayKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, dayIdxInMonth: number) => {
    let delta: number;
    if (e.key === 'ArrowRight') delta = 1;
    else if (e.key === 'ArrowLeft') delta = -1;
    else if (e.key === 'ArrowDown') delta = 7;
    else if (e.key === 'ArrowUp') delta = -7;
    else if (e.key === 'Home') {
      if (enabledDaysInMonth.length > 0) {
        e.preventDefault();
        dayButtonRefs.current[enabledDaysInMonth[0].dateStr]?.focus();
      }
      return;
    } else if (e.key === 'End') {
      if (enabledDaysInMonth.length > 0) {
        e.preventDefault();
        dayButtonRefs.current[enabledDaysInMonth[enabledDaysInMonth.length - 1].dateStr]?.focus();
      }
      return;
    } else {
      return;
    }

    e.preventDefault();
    const targetCell = grid.days[dayIdxInMonth + delta];
    if (targetCell && targetCell.dateStr >= todayKolkata) {
      dayButtonRefs.current[targetCell.dateStr]?.focus();
    }
  };

  const selectedSummaryText = selectedDate
    ? formatCalendarDateSummary(selectedDate)
    : '';

  return (
    <div className="vdr-cal" data-testid="inline-month-calendar">
      {/* Month / Year Navigation Bar */}
      <div className="vdr-cal__header">
        <button
          type="button"
          onClick={handlePrevMonth}
          disabled={isAtMinMonth}
          aria-label="Previous month"
          className="vdr-cal__nav-btn"
        >
          ‹
        </button>

        <div className="vdr-cal__month-label" aria-live="polite">
          {grid.monthYearLabel}
        </div>

        <button
          type="button"
          onClick={handleNextMonth}
          disabled={isAtMaxMonth}
          aria-label="Next month"
          className="vdr-cal__nav-btn"
        >
          ›
        </button>
      </div>

      {/* 7-Column Weekday Headings */}
      <div className="vdr-cal__weekdays" role="row" aria-hidden="true">
        {CALENDAR_WEEKDAY_SHORT.map((dayName) => (
          <div key={dayName} className="vdr-cal__weekday">
            {dayName}
          </div>
        ))}
      </div>

      {/* 7-Column Month Grid */}
      <div className="vdr-cal__grid" role="grid" aria-label={`Check-in calendar for ${grid.monthYearLabel}`}>
        {Array.from({ length: grid.leadingEmptyCells }).map((_, idx) => (
          <div key={`empty-${idx}`} className="vdr-cal__empty" aria-hidden="true" />
        ))}

        {grid.days.map((cell, idx) => {
          const isPast = cell.dateStr < todayKolkata;
          const isToday = cell.dateStr === todayKolkata;
          const isSelected = cell.dateStr === selectedDate;
          const isSoldOut = Boolean(!isPast && soldOutDates?.has(cell.dateStr));

          const statusTags: string[] = [];
          if (isToday) statusTags.push('Today');
          if (isSelected) statusTags.push('Selected');
          if (isPast) statusTags.push('Past date unavailable');
          if (isSoldOut) statusTags.push('Sold out for selected timing');

          const ariaLabel =
            statusTags.length > 0 ? `${cell.fullLabel}, ${statusTags.join(', ')}` : cell.fullLabel;

          const classNames = ['vdr-cal__day'];
          if (isPast) classNames.push('vdr-cal__day--past');
          if (isToday) classNames.push('vdr-cal__day--today');
          if (isSelected) classNames.push('vdr-cal__day--selected');
          if (isSoldOut) classNames.push('vdr-cal__day--soldout');

          return (
            <button
              key={cell.dateStr}
              ref={(el) => {
                dayButtonRefs.current[cell.dateStr] = el;
              }}
              type="button"
              disabled={isPast}
              aria-disabled={isPast}
              aria-pressed={isSelected}
              aria-current={isToday ? 'date' : undefined}
              aria-label={ariaLabel}
              data-date={cell.dateStr}
              onClick={() => onSelectDate(cell.dateStr)}
              onKeyDown={(e) => handleDayKeyDown(e, idx)}
              className={classNames.join(' ')}
            >
              <span className="vdr-cal__day-num">{cell.day}</span>
              {isSoldOut ? (
                <span className="vdr-cal__day-tag">Full</span>
              ) : isToday ? (
                <span className="vdr-cal__today-dot" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
      </div>

      {/* Selected Date Readable Summary */}
      <div className="vdr-cal__summary" data-testid="selected-date-summary" aria-live="polite">
        {selectedSummaryText ? (
          <span>
            Selected: <strong>{selectedSummaryText}</strong>
          </span>
        ) : (
          <span style={{ color: 'var(--text-muted)' }}>
            Select a date from the calendar to view IST arrival slots
          </span>
        )}
        <span className="vdr-cal__tz-pill">Asia/Kolkata (IST)</span>
      </div>

      {/* Subtle Visual Key */}
      <div className="vdr-cal__legend" aria-hidden="true">
        <span className="vdr-cal__legend-item">
          <span className="vdr-cal__swatch vdr-cal__swatch--today" />
          Today
        </span>
        <span className="vdr-cal__legend-item">
          <span className="vdr-cal__swatch vdr-cal__swatch--selected" />
          Selected
        </span>
        {soldOutDates && soldOutDates.size > 0 && (
          <span className="vdr-cal__legend-item">
            <span className="vdr-cal__swatch vdr-cal__swatch--soldout" />
            Sold out (current slot)
          </span>
        )}
      </div>
    </div>
  );
};
