use ironcalc::base::Model;
fn main() {
    let y = "DATE(2023,1,1),DATE(2024,1,1)";
    let l = "DATE(2023,7,1),DATE(2024,3,1)";
    let mut list: Vec<String> = Vec::new();
    for d in [y, l] {
        for f in [
            format!("=INTRATE({d},10000,10500,1)"), format!("=DISC({d},95,100,1)"),
            format!("=YIELDDISC({d},95,100,1)"), format!("=ACCRINTM({d},0.05,10000,1)"),
            format!("=PRICEDISC({d},0.05,100,1)"), format!("=RECEIVED({d},9500,0.05,1)"),
        ] { list.push(f); }
    }
    list.push("=RECEIVED(DATE(2023,1,1),DATE(2024,1,1),9500,1,1)".into());
    list.push("=ACCRINT(DATE(2023,7,1),DATE(2024,1,1),DATE(2024,1,1),0.05,10000,2,1)".into());
    let mut m = Model::new_empty("m", "en", "UTC", "en").unwrap();
    for (i, f) in list.iter().enumerate() { m.set_user_input(0, i as i32 + 1, 1, f.clone()).unwrap(); }
    m.evaluate();
    for (i, f) in list.iter().enumerate() {
        println!("SIDECAR {f} => {:?}", m.get_cell_value_by_index(0, i as i32 + 1, 1));
    }
}
