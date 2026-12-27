from rest_framework import serializers

TOO_SHORT = "Type at least 3 letters"


class PlaceSearchSerializer(serializers.Serializer):
    text = serializers.CharField(
        min_length=3,
        max_length=200,
        error_messages={
            "required": TOO_SHORT,
            "blank": TOO_SHORT,
            "min_length": TOO_SHORT,
            "max_length": "Type 200 letters or fewer",
        },
    )
