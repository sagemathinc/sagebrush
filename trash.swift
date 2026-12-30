import Foundation
let a = CommandLine.arguments
let u = URL(fileURLWithPath: a[2])
switch a[1] {
case "trash":
  var out: NSURL?
  do { try FileManager.default.trashItem(at: u, resultingItemURL: &out); print("trashed to", out?.path ?? "(not said)") }
  catch { let e = error as NSError; print("not trashed:", e.domain, e.code, e.localizedDescription) }
case "room":
  let v = try? u.resourceValues(forKeys: [.volumeAvailableCapacityKey, .volumeAvailableCapacityForImportantUsageKey, .volumeAvailableCapacityForOpportunisticUsageKey])
  print("free MB: plain", (v?.volumeAvailableCapacity ?? -1) / 1_000_000, "important", (v?.volumeAvailableCapacityForImportantUsage ?? -1) / 1_000_000, "opportunistic", (v?.volumeAvailableCapacityForOpportunisticUsage ?? -1) / 1_000_000)
case "ls":
  do { print("listed", try FileManager.default.contentsOfDirectory(atPath: a[2]).count, "entries") } catch { let e = (error as NSError).userInfo[NSUnderlyingErrorKey] as? NSError; print("can't list:", e?.domain ?? "", e?.code ?? 0) }
case "cloud":
  let v = try? u.resourceValues(forKeys: [.isUbiquitousItemKey, .volumeSupportsCaseSensitiveNamesKey, .volumeIsLocalKey]); print("in iCloud:", v?.isUbiquitousItem ?? "nil", "case matters:", v?.volumeSupportsCaseSensitiveNames ?? "nil", "local:", v?.volumeIsLocal ?? "nil")
default: exit(2) }
