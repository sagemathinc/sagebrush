# What agents in this container reach of the computer, from /run/sagebrush/container.json, a line each. With SB_RIGHTS=any it
# never says "only" or "closed" of a wall: one of those rights may lead round it.
def names: .read_only as $ro | .folders | map(. as $f | if ($ro | index([$f])) then $f + " (read only)" else $f end) | join(", ");
def services: if .network == "open" then ", and whatever this computer's own services hand out (a notebook server or a desktop that listens there can open files)" else "" end;
if .all_rights then
  "Agents have ALL RIGHTS on this computer, every file and every program, as Docker's socket is mounted. No other choice holds them back."
else
  (if .any_rights then "Agents may reach everything on this computer (SB_RIGHTS=any). What follows is only what was given by name." else empty end),
  (if .any_rights then "Folders: " + (if .folders == [] then "none" else names end) + services
   elif .folders != [] then "Agents reach these folders of this computer: " + names + services
   else "Agents reach no folder of this computer" + services end + "."),
  (if .others == [] then empty else "And these files or sockets: " + (.others | join(", ")) + "." end),
  (if .network == "open" then "Network: the internet, your home network and this computer's own services. On a rented machine also the address where the cloud hands out its passes."
   elif .any_rights then "Network: the internet."
   else "Network: the internet only. This computer's own services and your home network are closed." end)
end
