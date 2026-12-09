import unittest

from styles import STYLE_AMENITIES, hotel_styles, party_price

WORK = STYLE_AMENITIES["business"]


class StylesTest(unittest.TestCase):
    """The same cases as backend/src/modules/onboarding/onboarding-taste.spec.ts: both must label a hotel alike."""

    def test_a_style_needs_every_one_of_its_amenities(self):
        self.assertEqual(hotel_styles(WORK), {"business"})
        self.assertEqual(hotel_styles(WORK[:2]), set())
        self.assertEqual(hotel_styles(["Hồ bơi"]), set())
        self.assertEqual(hotel_styles(["Hồ bơi", "Spa & massage"]), {"resort"})

    def test_a_hotel_with_no_amenity_of_a_style_has_none(self):
        self.assertEqual(hotel_styles(), set())
        self.assertEqual(hotel_styles(["Bữa sáng", "Điều hòa"]), set())

    def test_a_hotel_can_be_two_styles(self):
        both = ["Hồ bơi", "Spa & massage", "Khu vui chơi trẻ em", "Bữa sáng"]
        self.assertEqual(hotel_styles(both), {"resort", "family"})

    def test_the_room_that_suits_a_party(self):
        offers = [(1, 120_000), (2, 260_000), (4, 450_000)]
        self.assertEqual(party_price(offers, "solo"), 120_000)
        self.assertEqual(party_price(offers, "couple"), 260_000)
        self.assertEqual(party_price(offers, "family"), 450_000)
        self.assertIsNone(party_price([(2, 400_000)], "family"))
        # No top: one guest may take a room for four.
        self.assertEqual(party_price([(4, 450_000)], "solo"), 450_000)
        self.assertIsNone(party_price(offers, None))


if __name__ == "__main__":
    unittest.main()
