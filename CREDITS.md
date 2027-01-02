# Photo credits

These photos of real evacuation maps are used to test how well signs are read. Except for the three samples below, they aren't stored in this repository: `npm run get-signs` downloads them from where they were published.

| Photo | Author | License | Source |
|---|---|---|---|
| 01-japan-hotel.jpg | David McKelvey | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:%E9%81%BF%E9%9B%A3%E7%B5%8C%E8%B7%AF_%283734667478%29.jpg) |
| 02-us-apartments.jpg | Payton Chung | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | [Flickr](https://www.flickr.com/photos/41813589@N00/54225498748) |
| 03-us-two-routes.jpg | bionicteaching | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) | [Flickr](https://www.flickr.com/photos/29096601@N00/14044952754) |
| 04-dublin-hotel.jpg | Sean MacEntee | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Fire_Escape_Plan_%285441749788%29.jpg) |
| 05-glasgow-hotel.jpg | Tbatb | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Escape_and_evacuation_plan_on_door_in_guest_room_in_a_hotel_in_Glasgow.jpg) |
| 06-new-jersey-church.jpg | Famartin | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:2016-03-12_14_26_40_Emergency_Exit_Plan_for_the_first_floor_of_the_Lawrence_Road_Presbyterian_Church_in_Lawrence%2C_New_Jersey.jpg) |
| 07-australia-university.jpg | Mahadhuss19 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Emergency_Floor_Plan.JPG) |
| 08-german-clinic.jpg | Asurnipal | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Oberaudorf-Clinic_Bad_Trissl-Escape_and_rescue-01ASD.jpg) |
| 09-dresden-university.jpg | Bybbisch94, Christian Gebhardt | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Dresden%2CTU-Geb%C3%A4ude_am_Weberplatz-Nordfl_000.jpg) |
| 10-quebec-terminal.jpg | Jeangagnon | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Terminus_Longueuil_-_2026-07-09_-_01.jpg) |
| 11-rome-hospital.jpg | CAPTAIN RAJU | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Evacuation_plan_in_San_Camillo_Hospital.02.jpg) |
| 12-swedish-office.png | Ryark.se | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Swedish_Evacuation_Plan_by_Ryark.png) |
| 13-trick-no-dot.jpg | Winghoomai | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:SZ_Dongguan_%E6%9D%B1%E8%8E%9E%E5%A4%AA%E5%AD%90%E9%85%92%E5%BA%97_Crown_Prince_Hotel_fire_case_escape_route_map_floorplan_Aug-2010_a.jpg) |
| 14-trick-one-exit.jpg | Cats' photos | [CC0](https://creativecommons.org/publicdomain/zero/1.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Safety_plan_of_a_small_Italian_business%2C_Chieti%2C_Italy.jpg) |
| 15-trick-steep-angle.jpg | Triplec85 | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Fluchtplan_Rettungsplan_Kaufm%C3%A4nnische_Schule_Tauberbischofsheim_Erdgeschoss_Hintereingang.jpg) |

## Photos in the app

Three of them are in this repository as samples, because their licenses allow it. We changed them:

| Folder | From | What we changed |
|---|---|---|
| `public/samples/hotel` | 01-japan-hotel.jpg by David McKelvey, CC BY 2.0 | A strip at the top cut off, made smaller, compressed, camera data removed. A cropped copy as a thumbnail |
| `public/samples/apartments` | 02-us-apartments.jpg by Payton Chung, CC BY 2.0 | A strip at the top cut off, compressed, camera data removed. A cropped copy as a thumbnail |
| `public/samples/office` | 12-swedish-office.png by Ryark.se, CC BY-SA 3.0 | The bottom quarter cut off, saved as JPEG. A cropped copy as a thumbnail. Our changed version is under the same license, [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |

The app also draws them as 3D floors. Each folder's `reading.json` is what Gemini read from the photo.
