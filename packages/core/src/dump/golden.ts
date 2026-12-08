/** Golden output of `dumpPackage(createTestPackage())` (docs/format/dump.md). */
export const GOLDEN_DUMP = `{
  "format": "siqraft-dump/1",
  "package": {
    "name": "Fixture",
    "version": 5,
    "id": "11111111-1111-1111-1111-111111111111",
    "restriction": "",
    "date": "01.01.2026",
    "publisher": "",
    "contactUri": "",
    "difficulty": 7,
    "logo": "",
    "language": "ru-RU",
    "tags": [
      "demo"
    ],
    "global": {
      "authors": [
        {
          "id": "a1",
          "name": "Name",
          "secondName": "Second",
          "surname": "Surname",
          "country": "Country",
          "city": "City"
        }
      ],
      "sources": [
        {
          "id": "s1",
          "author": "Author",
          "title": "Title",
          "year": 2020,
          "publish": "Publisher",
          "city": "City"
        }
      ]
    },
    "info": {
      "authors": [],
      "sources": [],
      "comments": "",
      "showmanComments": ""
    },
    "rounds": [
      {
        "name": "Round One",
        "type": "standart",
        "info": {
          "authors": [],
          "sources": [],
          "comments": "",
          "showmanComments": ""
        },
        "themes": [
          {
            "name": "Theme A",
            "info": {
              "authors": [],
              "sources": [],
              "comments": "",
              "showmanComments": ""
            },
            "questions": [
              {
                "price": 100,
                "type": "",
                "info": {
                  "authors": [],
                  "sources": [],
                  "comments": "",
                  "showmanComments": ""
                },
                "script": null,
                "params": [
                  {
                    "name": "question",
                    "kind": "content",
                    "isRef": false,
                    "items": [
                      {
                        "type": "text",
                        "value": "First question",
                        "isRef": false,
                        "placement": "screen",
                        "durationMs": 0,
                        "waitForFinish": true
                      }
                    ]
                  }
                ],
                "right": [
                  "Right"
                ],
                "wrong": []
              },
              {
                "price": 200,
                "type": "secret",
                "info": {
                  "authors": [],
                  "sources": [],
                  "comments": "",
                  "showmanComments": ""
                },
                "script": [
                  {
                    "type": "showContent",
                    "params": [
                      {
                        "name": "content",
                        "kind": "content",
                        "isRef": false,
                        "items": [
                          {
                            "type": "text",
                            "value": "From the script",
                            "isRef": false,
                            "placement": "screen",
                            "durationMs": 0,
                            "waitForFinish": true
                          }
                        ]
                      },
                      {
                        "name": "grouped",
                        "kind": "group",
                        "isRef": false,
                        "params": [
                          {
                            "name": "inner",
                            "kind": "simple",
                            "isRef": false,
                            "value": "value"
                          }
                        ]
                      }
                    ]
                  },
                  {
                    "type": "accept",
                    "params": [
                      {
                        "name": "answer",
                        "kind": "content",
                        "isRef": false,
                        "items": [
                          {
                            "type": "text",
                            "value": "Accept",
                            "isRef": false,
                            "placement": "screen",
                            "durationMs": 0,
                            "waitForFinish": true
                          }
                        ]
                      }
                    ]
                  }
                ],
                "params": [
                  {
                    "name": "theme",
                    "kind": "simple",
                    "isRef": false,
                    "value": "New theme"
                  },
                  {
                    "name": "price",
                    "kind": "numberSet",
                    "isRef": false,
                    "minimum": 100,
                    "maximum": 500,
                    "step": 100
                  },
                  {
                    "name": "selectionMode",
                    "kind": "simple",
                    "isRef": false,
                    "value": "exceptCurrent"
                  },
                  {
                    "name": "question",
                    "kind": "content",
                    "isRef": false,
                    "items": [
                      {
                        "type": "text",
                        "value": "Second question",
                        "isRef": false,
                        "placement": "screen",
                        "durationMs": 0,
                        "waitForFinish": true
                      }
                    ]
                  }
                ],
                "right": [
                  "Right",
                  "Also right"
                ],
                "wrong": [
                  "Wrong"
                ]
              }
            ]
          },
          {
            "name": "Theme B",
            "info": {
              "authors": [],
              "sources": [],
              "comments": "",
              "showmanComments": ""
            },
            "questions": [
              {
                "price": 300,
                "type": "noRisk",
                "info": {
                  "authors": [],
                  "sources": [],
                  "comments": "",
                  "showmanComments": ""
                },
                "script": null,
                "params": [
                  {
                    "name": "question",
                    "kind": "content",
                    "isRef": false,
                    "items": [
                      {
                        "type": "text",
                        "value": "Third question",
                        "isRef": false,
                        "placement": "screen",
                        "durationMs": 0,
                        "waitForFinish": true
                      }
                    ]
                  }
                ],
                "right": [
                  "Right"
                ],
                "wrong": []
              }
            ]
          }
        ]
      },
      {
        "name": "Final",
        "type": "final",
        "info": {
          "authors": [],
          "sources": [],
          "comments": "",
          "showmanComments": ""
        },
        "themes": [
          {
            "name": "Theme F",
            "info": {
              "authors": [],
              "sources": [],
              "comments": "",
              "showmanComments": ""
            },
            "questions": [
              {
                "price": 0,
                "type": "",
                "info": {
                  "authors": [],
                  "sources": [],
                  "comments": "",
                  "showmanComments": ""
                },
                "script": null,
                "params": [
                  {
                    "name": "question",
                    "kind": "content",
                    "isRef": false,
                    "items": [
                      {
                        "type": "text",
                        "value": "Final question",
                        "isRef": false,
                        "placement": "screen",
                        "durationMs": 0,
                        "waitForFinish": true
                      }
                    ]
                  }
                ],
                "right": [
                  "Right"
                ],
                "wrong": []
              }
            ]
          }
        ]
      }
    ]
  },
  "quality": true,
  "media": {
    "Images": [],
    "Audio": [],
    "Video": [],
    "Html": []
  }
}
`;
