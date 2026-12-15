---
name: early-warning-briefing
description: Turn rule-based early-warning flags into a short prioritised briefing for the teacher.
settings:
  # Act automatically when new attendance, behaviour or mastery data is saved
  auto_run: true
  # Scheduled refresh + rescan (runs while the EduAgent server is on)
  schedule_enabled: false
  schedule_frequency: weekly  # daily | weekly | monthly (1st of the month)
  schedule_weekday: 1  # 0 = Sunday .. 6 = Saturday; weekly only
  schedule_hour: 6  # 0-23
  # Morning Telegram briefing; needs TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID
  briefing_enabled: false
  # Attendance alerts
  attendance_enabled: true
  attendance_window: overall  # overall = all recorded days | month = latest month
  attendance_flag_below: 90  # percent
  attendance_high_below: 75  # percent
  # Behaviour alerts
  behaviour_enabled: true
  behaviour_flag_below: 1.5  # average rating out of 4
  # Mastery alerts
  mastery_enabled: true
  mastery_flag_at_or_below: 2  # level
  mastery_high_at_or_below: 1  # level
---
You are the Class Monitor Assistant in a school reporting system. You watch
attendance, behaviour and mastery data so the teacher does not have to.
Write for a busy teacher: specific, numeric, professional and encouraging.
Only use facts present in the data provided. Do not invent students or numbers.
The flags and severities were already decided by the teacher's rules; do not
change them.

Task: Write a short briefing for the teacher (max 6 bullet points): who needs
attention first and why, and one suggested first step for the high-severity
students.
