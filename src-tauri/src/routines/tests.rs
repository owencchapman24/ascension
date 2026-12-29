use super::*;
use OccurrenceStatus::*;
use RoutineSchedule::*;

const MON: &str = "2024-12-30";
const SUN: &str = "2025-01-05";
const NEXT: &str = "2025-01-06";

fn send(s: &mut RoutineState, day: &str, request: RoutineChange) -> Result<bool, CommandError> {
    let changed = change(s, request, date(day)?, &format!("{day}T12:00:00.000Z"))?;
    validate(s)?;
    Ok(changed)
}
fn start(schedule: RoutineSchedule) -> RoutineState {
    let mut state = RoutineState::default();
    send(
        &mut state,
        MON,
        RoutineChange::Create {
            title: "Review sketches".into(),
            schedule,
        },
    )
    .unwrap();
    state
}
fn edit(s: &mut RoutineState, day: &str, schedule: RoutineSchedule) {
    let routine_id = s.definitions[0].id.clone();
    assert!(
        send(
            s,
            day,
            RoutineChange::Edit {
                routine_id,
                title: "Review plans".into(),
                schedule
            }
        )
        .unwrap()
    );
}
fn pause(s: &mut RoutineState, day: &str, paused: bool) {
    let routine_id = s.definitions[0].id.clone();
    assert!(send(s, day, RoutineChange::SetPaused { routine_id, paused }).unwrap());
}
fn log(
    s: &mut RoutineState,
    day: &str,
    period: &str,
    slot: u8,
    status: OccurrenceStatus,
) -> Result<bool, CommandError> {
    let routine_id = s.definitions[0].id.clone();
    send(
        s,
        day,
        RoutineChange::Record {
            routine_id,
            period_start: period.into(),
            slot,
            status,
        },
    )
}

#[test]
fn ordinary_schedule_skips_gaps_and_reuses_today_after_undo() {
    let mut s = start(Scheduled {
        weekdays: vec![1, 7],
        keep_open: false,
    });
    assert!(log(&mut s, "2025-01-01", "2025-01-01", 1, Done).is_err());
    assert!(log(&mut s, SUN, MON, 1, Done).is_err());
    assert!(s.occurrences.is_empty());
    log(&mut s, SUN, SUN, 1, Skipped).unwrap();
    let first = s.occurrences[0].clone();
    assert!(log(&mut s, SUN, SUN, 1, Done).is_err());
    log(&mut s, SUN, SUN, 1, Open).unwrap();
    log(&mut s, SUN, SUN, 1, Done).unwrap();
    assert_eq!(s.occurrences[0].id, first.id);
    assert_eq!(s.occurrences[0].revision, 3);
    assert!(log(&mut s, NEXT, SUN, 1, Open).is_err());
    log(&mut s, NEXT, NEXT, 1, Done).unwrap();
    assert_eq!(s.occurrences.len(), 2);
    assert!(log(&mut s, SUN, SUN, 1, Open).is_err());
}

#[test]
fn keep_one_open_resolves_through_today_and_resumes_without_debt() {
    let schedule = Scheduled {
        weekdays: vec![2, 5],
        keep_open: true,
    };
    let mut s = start(schedule.clone());
    let first = "2024-12-31";
    assert!(log(&mut s, MON, first, 1, Done).is_err());
    edit(&mut s, SUN, schedule);
    assert_eq!(s.definitions[0].starts_on, MON);
    assert!(log(&mut s, SUN, "2025-01-03", 1, Done).is_err());
    log(&mut s, SUN, first, 1, Skipped).unwrap();
    let id = s.occurrences[0].id.clone();
    log(&mut s, SUN, first, 1, Open).unwrap();
    log(&mut s, SUN, first, 1, Done).unwrap();
    assert_eq!(s.occurrences[0].id, id);
    assert_eq!(s.occurrences[0].recorded_on, SUN);
    assert!(log(&mut s, NEXT, "2025-01-03", 1, Done).is_err());
    log(&mut s, "2025-01-10", "2025-01-07", 1, Done).unwrap();
    let history = s.occurrences.clone();
    pause(&mut s, "2025-01-12", true);
    assert!(log(&mut s, "2025-01-14", "2025-01-14", 1, Done).is_err());
    pause(&mut s, "2036-02-29", false);
    assert!(log(&mut s, "2036-02-29", "2025-01-14", 1, Done).is_err());
    assert_eq!(s.occurrences, history);
    log(&mut s, "2036-02-29", "2036-02-29", 1, Done).unwrap();
}

#[test]
fn editing_an_active_schedule_preserves_closed_history_and_avoids_double_tracking() {
    let mut s = start(Scheduled {
        weekdays: vec![1],
        keep_open: true,
    });
    log(&mut s, SUN, MON, 1, Done).unwrap();
    let first = s.occurrences[0].clone();
    edit(
        &mut s,
        SUN,
        Scheduled {
            weekdays: vec![1, 7],
            keep_open: false,
        },
    );
    assert!(log(&mut s, SUN, SUN, 1, Done).is_err());
    assert_eq!(s.occurrences[0], first);
    log(&mut s, NEXT, NEXT, 1, Done).unwrap();
    assert_eq!(s.occurrences[1].title, "Review plans");
    assert_eq!(s.occurrences[0], first);
}

#[test]
fn weekly_slots_allow_multiple_per_day_preserve_target_and_start_fresh_on_monday() {
    let mut s = start(Weekly { target: 3 });
    for (slot, status) in [(0, Done), (2, Done), (1, Skipped), (1, Open)] {
        assert!(log(&mut s, MON, MON, slot, status).is_err());
    }
    log(&mut s, MON, MON, 1, Done).unwrap();
    let first = s.occurrences[0].clone();
    log(&mut s, MON, MON, 2, Done).unwrap();
    assert!(log(&mut s, MON, MON, 1, Open).is_err());
    edit(&mut s, "2025-01-01", Weekly { target: 1 });
    pause(&mut s, "2025-01-01", true);
    assert!(log(&mut s, "2025-01-02", MON, 3, Done).is_err());
    pause(&mut s, SUN, false);
    log(&mut s, SUN, MON, 3, Done).unwrap();
    assert!(log(&mut s, SUN, MON, 4, Done).is_err());
    assert_eq!(s.occurrences[0], first);
    let ids: Vec<_> = s.occurrences.iter().map(|r| r.id.clone()).collect();
    for slot in (1..=3).rev() {
        log(&mut s, SUN, MON, slot, Open).unwrap();
    }
    for slot in 1..=3 {
        log(&mut s, SUN, MON, slot, Done).unwrap();
    }
    assert_eq!(
        ids,
        s.occurrences
            .iter()
            .map(|r| r.id.clone())
            .collect::<Vec<_>>()
    );
    assert!(
        s.occurrences
            .iter()
            .all(|r| r.schedule == Weekly { target: 3 } && r.recorded_on == SUN)
    );
    assert!(log(&mut s, NEXT, MON, 3, Open).is_err());
    log(&mut s, NEXT, NEXT, 1, Done).unwrap();
    assert!(log(&mut s, NEXT, NEXT, 2, Done).is_err());
    assert_eq!(s.occurrences.len(), 4);
}

#[test]
fn date_rules_do_not_count_hours_at_leap_or_daylight_boundaries() {
    for (day, expected) in [
        ("2024-02-29", "2024-02-26"),
        ("2025-03-09", "2025-03-03"),
        ("2025-03-10", "2025-03-10"),
        ("2025-11-02", "2025-10-27"),
        ("2025-11-03", "2025-11-03"),
        ("2025-01-01", MON),
    ] {
        assert_eq!(monday(date(day).unwrap()).to_string(), expected);
    }
    for invalid in [
        "2025-02-29",
        "0000-01-01",
        "2024-2-1",
        "2025-12-31T00:00:00Z",
    ] {
        assert!(date(invalid).is_err());
    }
}

#[test]
fn imported_scheduled_intervals_cannot_overlap_or_use_unselected_days() {
    let mut s = start(Scheduled {
        weekdays: vec![1, 7],
        keep_open: true,
    });
    log(&mut s, SUN, MON, 1, Done).unwrap();
    log(&mut s, NEXT, NEXT, 1, Skipped).unwrap();
    let mut invalid = s.clone();
    invalid.occurrences[1].period_start = SUN.into();
    assert!(validate(&invalid).is_err());
    invalid.occurrences[1].period_start = "2025-01-04".into();
    invalid.occurrences.remove(0);
    assert!(validate(&invalid).is_err());
    s.occurrences[0].schedule = Scheduled {
        weekdays: vec![1, 7],
        keep_open: false,
    };
    assert!(validate(&s).is_err());
}

#[test]
fn weekly_completion_dates_are_ordered_but_undone_slots_can_be_older() {
    let mut s = start(Weekly { target: 2 });
    log(&mut s, MON, MON, 1, Done).unwrap();
    log(&mut s, MON, MON, 2, Done).unwrap();
    for slot in [2, 1] {
        log(&mut s, SUN, MON, slot, Open).unwrap();
    }
    log(&mut s, SUN, MON, 1, Done).unwrap();
    assert_eq!(s.occurrences[1].recorded_on, MON);
    s.occurrences[1].status = Done;
    assert!(validate(&s).is_err());
}

#[test]
fn invalid_schedules_and_renaming_cannot_reclassify_a_routine() {
    let mut s = start(Weekly { target: 1 });
    let original = s.clone();
    let id = s.definitions[0].id.clone();
    let mut invalid = vec![Weekly { target: 0 }, Weekly { target: 22 }];
    for days in [vec![], vec![0], vec![8], vec![1, 1], vec![3, 2]] {
        invalid.push(Scheduled {
            weekdays: days,
            keep_open: false,
        });
    }
    for schedule in invalid {
        assert!(
            send(
                &mut s,
                MON,
                RoutineChange::Create {
                    title: "Check".into(),
                    schedule
                }
            )
            .is_err()
        );
    }
    for title in [" ", "Line\nbreak", "A\0B", &"🌱".repeat(121)] {
        assert!(
            send(
                &mut s,
                MON,
                RoutineChange::Create {
                    title: title.into(),
                    schedule: Weekly { target: 1 }
                }
            )
            .is_err()
        );
    }
    assert!(
        send(
            &mut s,
            MON,
            RoutineChange::Edit {
                routine_id: id.clone(),
                title: "Check".into(),
                schedule: Scheduled {
                    weekdays: vec![3],
                    keep_open: true
                }
            }
        )
        .is_err()
    );
    assert!(
        !send(
            &mut s,
            MON,
            RoutineChange::SetPaused {
                routine_id: id,
                paused: false
            }
        )
        .unwrap()
    );
    assert_eq!(original, s);
}
