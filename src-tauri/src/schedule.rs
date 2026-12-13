use chrono::{NaiveDate, NaiveTime};
use std::collections::HashSet;

pub(crate) fn validate_day(day: NaiveDate) -> Result<(), String> {
    let min = NaiveDate::from_ymd_opt(1900, 1, 1).unwrap();
    let max = NaiveDate::from_ymd_opt(9998, 12, 31).unwrap();
    if !(min..=max).contains(&day) {
        return Err("A data deve estar entre 1900 e 9998.".into());
    }
    Ok(())
}

pub(crate) fn valid_time(value: &str) -> bool {
    NaiveTime::parse_from_str(value, "%H:%M")
        .is_ok_and(|time| time.format("%H:%M").to_string() == value)
}

// 1 = segunda-feira, 7 = domingo. A ordem recebida não altera a regra.
pub(crate) fn valid_weekdays(days: &[u32]) -> bool {
    (1..=7).contains(&days.len())
        && days.iter().all(|day| (1..=7).contains(day))
        && days.iter().collect::<HashSet<_>>().len() == days.len()
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn weekday_sets_are_nonempty_unique_and_order_independent() {
        assert!(valid_weekdays(&[7, 1, 4]));
        for days in [&[][..], &[0], &[8], &[1, 5, 1]] {
            assert!(!valid_weekdays(days));
        }
    }
}
