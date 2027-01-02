"""Gives a throwaway seed plenty of gold and supplies and a party, so more screens can be reached."""
import glob, json, sys

for file in glob.glob(sys.argv[1] + "/profiles/*/save.json"):
    save = json.load(open(file))
    save["gold"] = 100000
    save["town"]["supplies"] = 500
    save["town"]["science"] = 100
    save["party"][0] = save["characters"][0]["id"]
    json.dump(save, open(file, "w"))
