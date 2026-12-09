"""Which travel styles a hotel is, read from the amenities it lists.

There is no style column on a hotel, and its description is the owner's own words, so a style is never read from the
text: a hotel is of a style when it lists every amenity of that style (hotel or room amenities), a fact a guest can
check on the hotel's page. Large booking sites label hotels the same way: by property type and amenities, never by the
words of the listing. A style no amenity can vouch for ("nature", "food & culture", "café & photos") is not a label.

KEEP IN STEP with backend/src/modules/onboarding/onboarding-taste.ts (`HOTEL_STYLES`): the onboarding screen, the
search filter and the badges label hotels by the same rule. Change both files together.
"""

# Each style with the catalogue amenity names a hotel must list, all of them, to be of it.
STYLE_AMENITIES = {
    "resort": ("Hồ bơi", "Spa & massage"),
    "business": ("Wi-Fi miễn phí", "Bàn làm việc", "Lễ tân 24/7"),
    "family": ("Khu vui chơi trẻ em",),
}


def hotel_styles(amenity_names=()):
    """The styles the hotel is: those whose every amenity it lists. Empty when it lists none of them in full."""
    names = set(amenity_names)
    return {style for style, needed in STYLE_AMENITIES.items() if all(name in names for name in needed)}


# Who the guest travels with (`travelParty`) and the room it needs: guests a room type must hold, (fewest, most; None
# for no top). No top for any party: one guest may take a room for four, as on any booking site, and the price quoted
# is the cheapest room that holds them. A family is still not offered a tower of doubles.
# KEEP IN STEP with backend onboarding-taste.ts `PARTY_ROOMS`.
PARTY_ROOMS = {"solo": (1, None), "couple": (2, None), "family": (3, None), "group": (3, None)}


def party_price(offers, party):
    """The cheapest base price per night of a room type that suits the party, from `offers` as (guests it holds, price)
    pairs; None when no room suits it. Always None for a party that is not one of PARTY_ROOMS."""
    room = PARTY_ROOMS.get(party or "")
    if room is None:
        return None
    low, high = room
    fits = [price for guests, price in offers if guests >= low and (high is None or guests <= high)]
    return min(fits) if fits else None
