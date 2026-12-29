use serde_json::{json, Value};
use std::collections::HashMap;

pub(super) fn counts(keys: &Value) -> Value {
    let mut counts = HashMap::new();
    for key in keys
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(Value::as_str)
    {
        *counts.entry(key).or_insert(0usize) += 1;
    }
    json!(counts)
}

pub(super) fn sequence(body: &Value) -> super::Result<Value> {
    let start = body["start"].as_u64().ok_or("起始编号无效")?;
    let width = body["width"].as_u64().ok_or("位数无效")? as usize;
    let ids = body["ids"].as_array().ok_or("缺少编号项目")?;
    let prefix = body["prefix"].as_str().ok_or("缺少前缀")?;
    if !(1..=9).contains(&width)
        || prefix.is_empty()
        || prefix.len() > 400
        || ids.is_empty()
        || start.saturating_add(ids.len() as u64) > 10u64.pow(width as u32)
    {
        return Err("请增加编号位数或减小起始编号".into());
    }
    Ok(Value::Array(
        ids.iter()
            .enumerate()
            .map(
                |(i, id)| json!({"id":id,"baseName":format!("{prefix}_{:0width$}",start+i as u64)}),
            )
            .collect(),
    ))
}

#[test]
fn menu_counts_and_sequence_limits() {
    assert_eq!(
        counts(&json!(["jpg", "jpg", "raw"])),
        json!({"jpg":2,"raw":1})
    );
    let mut b = json!({"prefix":"夏","width":3,"start":7,"ids":[8,1]});
    assert_eq!(
        sequence(&b).unwrap()[1],
        json!({"id":1,"baseName":"夏_008"})
    );
    b["start"] = json!(999);
    assert!(sequence(&b).is_err());
}
