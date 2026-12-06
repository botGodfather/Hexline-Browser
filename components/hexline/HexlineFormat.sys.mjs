/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at http://mozilla.org/MPL/2.0/. */

// Times and dates as the user chose them (Settings > General > Date and time): every Hexline page formats through here
// (new tab, Library, Updates and about, Claude usage).
//   hexline.timeFormat: "12h" (2:30 PM, the default) or "24h" (14:30)
//   hexline.dateFormat: "dmy" (Sunday 6 December, the default), "mdy" (Sunday, December 6) or "ymd" (2026-12-06)

export const TIME_PREF = "hexline.timeFormat";
export const DATE_PREF = "hexline.dateFormat";

const locale = () => Services.locale.appLocaleAsBCP47;
const timeFormat = () => (Services.prefs.getStringPref(TIME_PREF, "12h") === "24h" ? "24h" : "12h");
const dateFormat = () => {
  let v = Services.prefs.getStringPref(DATE_PREF, "dmy");
  return ["dmy", "mdy", "ymd"].includes(v) ? v : "dmy";
};

const part = (date, options) => new Intl.DateTimeFormat(locale(), options).format(date);
const pad = n => String(n).padStart(2, "0");
const iso = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;

export const HexlineFormat = {
  // 2:30 PM or 14:30
  time(date) {
    if (timeFormat() === "24h") {
      return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }
    return part(date, { hour: "numeric", minute: "2-digit", hourCycle: "h12" });
  },

  // Sunday 6 December / Sunday, December 6 / Sunday 2026-12-06 (weekday optional)
  longDate(date, { weekday = true } = {}) {
    let day = weekday ? part(date, { weekday: "long" }) : "";
    let month = part(date, { month: "long" });
    let d = date.getDate();
    switch (dateFormat()) {
      case "mdy":
        return weekday ? `${day}, ${month} ${d}` : `${month} ${d}`;
      case "ymd":
        return weekday ? `${day} ${iso(date)}` : iso(date);
      default:
        return weekday ? `${day} ${d} ${month}` : `${d} ${month}`;
    }
  },

  // 6 Dec / Dec 6 / 2026-12-06
  shortDate(date) {
    let month = part(date, { month: "short" });
    switch (dateFormat()) {
      case "mdy":
        return `${month} ${date.getDate()}`;
      case "ymd":
        return iso(date);
      default:
        return `${date.getDate()} ${month}`;
    }
  },

  // A day and a time: "Monday 2:30 PM" (within a week) or "6 Dec 2:30 PM".
  dayAndTime(date) {
    let days = (date - new Date()) / 86400000;
    let day = Math.abs(days) < 6 ? part(date, { weekday: "long" }) : this.shortDate(date);
    return `${day} ${this.time(date)}`;
  },
};
