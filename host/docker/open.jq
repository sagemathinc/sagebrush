# What agents in this container reach of the computer, from /run/sagebrush/container.json, a line each. With SB_RIGHTS=any
# or SB_SUDO=on it never says "only" or "closed" of a wall: one of those rights, or root in here, may lead round it.
def loose: .any_rights or .sudo;
def outside($at): . as $f | if $at[$f] then $f + ", which is " + $at[$f] + " on this computer's disk" else $f end;
def names: .read_only as $ro | (.places // {}) as $at | .folders | map(. as $f | outside($at) + (if ($ro | index([$f])) then " (read only)" else "" end)) | join("; ");
def services: if .network == "open" then ", and whatever this computer's own services hand out (a notebook server or a desktop that listens there can open files)" else "" end;
if .all_rights then
  "Agents have ALL RIGHTS on this computer, every file and every program, as Docker's socket is mounted. No other choice holds them back."
else
  (if .any_rights then "Agents may reach everything on this computer (SB_RIGHTS=any). What follows is only what was given by name." else empty end),
  (if .sudo then "Agents are root in this container when they like (SB_SUDO=on), so none of its walls is claimed. What follows is only what was given by name." else empty end),
  (if loose then "Folders: " + (if .folders == [] then "none" else names end) + services
   elif .folders != [] then "Agents reach these folders of this computer: " + names + services
   elif .network == "open" then "Agents were given no folder of this computer, but they reach whatever its own services hand out (a notebook server or a desktop that listens there can open files)"
   else "Agents reach no folder of this computer" end + "."),
  ((.yours // [])[] | "What agents write in " + . + " can run as you, outside of this container: your shell and programs take settings from there."),
  (if .others == [] then empty else "And these files, folders or sockets: " + ((.places // {}) as $at | .others | map(outside($at)) | join("; ")) + "." end),
  (if .network == "open" then "Network: the internet, your home network and this computer's own services. On a rented machine also the address where the cloud hands out its passes."
   elif loose then "Network: the internet."
   elif (.addresses // []) != [] then "Network: the internet only. Your home network is closed, and so are this computer's own services, by every address of its own that the line named (" + (if .public == [] then "none of them is public" else "public: " + (.public | join(", ")) end) + ")."
   else "Network: the internet only. Your home network is closed, and so are this computer's own services by its private addresses. The line named no address of its own (SB_ADDRESSES): if this computer has a public address of its own, as rented servers often do, agents can reach its services by that address, also those that only your provider's firewall hides from the internet." end),
  (if (.not_taken // []) == [] then empty else "Left out of SB_ADDRESSES, as they aren't whole IPv4 addresses: " + (.not_taken | join("; ")) end)
end
